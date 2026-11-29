//! The wall for axum, around a router.
#![cfg(feature = "axum")]

use std::convert::Infallible;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::Duration;

use axum::body::Body;
use axum::extract::Request;
use axum::http::header::CACHE_CONTROL;
use axum::http::request::Parts;
use axum::http::{Method, StatusCode};
use axum::middleware::{from_fn, Next};
use axum::response::{Html, IntoResponse, Response};
use axum::routing::get;
use axum::Router;
use site_paths::axum::Wall;
use tower::limit::ConcurrencyLimitLayer;
use tower::{Service, ServiceBuilder, ServiceExt};
use tower_http::normalize_path::NormalizePathLayer;
use tower_layer::Layer;

/// What a small site's sign-in leaves on a request: who its caller is.
#[derive(Clone)]
struct Signed(&'static str);

/// The small site's sign-in, which knows its callers by what they send.
async fn sign_in(mut request: Request, next: Next) -> Response {
    let sent = request
        .headers()
        .get("cookie")
        .and_then(|sent| sent.to_str().ok());
    match sent {
        Some("session=of-the-staff") => request.extensions_mut().insert(Signed("staff")),
        Some("session=of-a-customer") => request.extensions_mut().insert(Signed("customer")),
        _ => None,
    };
    next.run(request).await
}

/// The small site's own decision of who is let into the staff's part.
async fn is_staff(request: Parts) -> bool {
    request
        .extensions
        .get::<Signed>()
        .is_some_and(|signed| signed.0 == "staff")
}

async fn nobody(_request: Parts) -> bool {
    false
}

/// A small site's routes: a page for everybody, and two routes of the
/// staff's, one of them with a parameter.
fn routes() -> Router {
    Router::new()
        .route("/", get(|| async { "the shop" }))
        .route("/health", get(|| async { "well" }))
        .route("/admin/users", get(|| async { "rows" }))
        .route("/admin/{tenant}/users", get(|| async { "rows" }))
}

/// The small site behind a wall around the staff's part, and its
/// sign-in around the wall.
fn site() -> Router {
    let walled = Wall::under("/admin", is_staff).around(routes());
    Router::new()
        .fallback_service(walled)
        .layer(from_fn(sign_in))
}

/// What a site answered: the status, every header, and the body.
#[derive(Debug, PartialEq)]
struct Answer {
    status: StatusCode,
    headers: Vec<(String, String)>,
    body: String,
}

impl Answer {
    fn says(&self, name: &str) -> Vec<&str> {
        let named = self.headers.iter().filter(|(header, _)| header == name);
        named.map(|(_, value)| value.as_str()).collect()
    }

    /// The answer without what it says of caches.
    fn but_for_caches(mut self) -> Self {
        self.headers.retain(|(name, _)| name != "cache-control");
        self
    }
}

async fn asked_as<S>(site: &S, method: Method, path: &str, who: Option<&str>) -> Answer
where
    S: Service<Request, Error = Infallible> + Clone,
    S::Response: IntoResponse,
{
    let mut request = Request::builder().method(method).uri(path);
    if let Some(who) = who {
        request = request.header("cookie", format!("session=of-{who}"));
    }
    let answered = site
        .clone()
        .oneshot(request.body(Body::empty()).unwrap())
        .await;
    let answer = answered.unwrap().into_response();
    let said = answer.headers().iter();
    let mut headers: Vec<_> = said
        .map(|(name, value)| (name.to_string(), value.to_str().unwrap().to_owned()))
        .collect();
    headers.sort();
    let status = answer.status();
    let body = axum::body::to_bytes(answer.into_body(), usize::MAX)
        .await
        .unwrap();
    Answer {
        status,
        headers,
        body: String::from_utf8(body.to_vec()).unwrap(),
    }
}

async fn asked<S>(site: &S, path: &str) -> Answer
where
    S: Service<Request, Error = Infallible> + Clone,
    S::Response: IntoResponse,
{
    asked_as(site, Method::GET, path, None).await
}

/// Holds an answer to what a caller who is kept out gets: that nothing
/// is there, and that no cache may keep the answer.
fn is_kept_out(answer: &Answer) {
    assert_eq!(
        (answer.status, answer.says("cache-control")),
        (StatusCode::NOT_FOUND, vec!["private, no-store"])
    );
}

#[tokio::test]
async fn whoever_is_kept_out_is_answered_alike_whether_a_route_is_there_or_not() {
    let asked_of_the_wall = Arc::new(AtomicUsize::new(0));
    let counted = Arc::clone(&asked_of_the_wall);
    let wall = Wall::under("/admin", move |request| {
        counted.fetch_add(1, Ordering::Relaxed);
        is_staff(request)
    });
    let site = from_fn(sign_in).layer(wall.around(routes()));

    // A name that is not there, and what it is answered with in every
    // header, for each way of asking.
    let methods = [Method::GET, Method::HEAD, Method::OPTIONS, Method::POST];
    let mut asks = 0;
    for method in methods {
        let missing = asked_as(&site, method.clone(), "/admin/qzvkp", None).await;
        is_kept_out(&missing);
        // A route that is there, another spelling of it, and dots where
        // a route has a parameter are answered no other way.
        let within = [
            "/admin/users",
            "/admin",
            "/admin/",
            "/Admin//users",
            "//admin/users",
            "/%61dmin/users",
            "/admin;v=1/users",
            "/admin/x/users",
            "/admin/../users",
            "/admin/%2e%2e/users",
            "/admin/..;/users",
            "/x/../admin/%2e%2e/users",
        ];
        for path in within {
            assert_eq!(
                asked_as(&site, method.clone(), path, None).await,
                missing,
                "{method} {path}"
            );
            assert_eq!(
                asked_as(&site, method.clone(), path, Some("a-customer")).await,
                missing,
                "a customer, {method} {path}"
            );
        }
        asks += 1 + within.len() * 2;
        // But for what it says of caches, the wall's own answer is the
        // router's for a path it does not have.
        assert_eq!(
            missing.but_for_caches(),
            asked_as(&routes(), method.clone(), "/qzvkp", None).await,
            "{method}"
        );
    }

    // The staff go on to the routes.
    for path in ["/admin/users", "/admin/x/users"] {
        let rows = asked_as(&site, Method::GET, path, Some("the-staff")).await;
        assert_eq!(rows, asked(&routes(), path).await, "{path}");
        assert_eq!(rows.body, "rows");
    }
    assert_eq!(asked_of_the_wall.load(Ordering::Relaxed), asks + 2);

    // The rest of the site is as it was, and nothing is asked of the
    // decision for it. What only begins like the part is none of it.
    for path in ["/", "/administrators"] {
        assert_eq!(
            asked(&site, path).await,
            asked(&routes(), path).await,
            "{path}"
        );
    }
    assert_eq!(asked_of_the_wall.load(Ordering::Relaxed), asks + 2);
}

#[tokio::test]
async fn what_says_who_is_signed_in_goes_around_the_wall() {
    // On a router that has the walled site and nothing else, as a layer
    // goes on any router.
    let site = site();
    is_kept_out(&asked(&site, "/admin/users").await);
    is_kept_out(&asked_as(&site, Method::GET, "/admin/users", Some("a-customer")).await);
    assert_eq!(
        asked_as(&site, Method::GET, "/admin/users", Some("the-staff"))
            .await
            .body,
        "rows"
    );
    assert_eq!(asked(&site, "/").await.body, "the shop");

    // A decision may wait for what it asks.
    let waits = |request: Parts| async move {
        tokio::task::yield_now().await;
        is_staff(request).await
    };
    let site = from_fn(sign_in).layer(Wall::under("/admin", waits).around(routes()));
    is_kept_out(&asked(&site, "/admin/users").await);
    assert_eq!(
        asked_as(&site, Method::GET, "/admin/users", Some("the-staff"))
            .await
            .body,
        "rows"
    );
}

#[tokio::test]
async fn an_answer_of_the_sites_own_is_given_where_there_is_one_and_no_cache_may_keep_it() {
    // The site's page for a path it does not have says otherwise of
    // caches.
    let page = |request: Parts| async move {
        let said = [(CACHE_CONTROL, "public, max-age=60")];
        (
            StatusCode::NOT_FOUND,
            said,
            Html(format!("nothing at {}", request.uri.path())),
        )
    };
    let site = Wall::under("/admin", nobody).missing(page).around(routes());

    let answer = asked(&site, "/admin/users").await;
    is_kept_out(&answer);
    assert_eq!(answer.says("content-type"), ["text/html; charset=utf-8"]);
    assert_eq!(answer.body, "nothing at /admin/users");
}

#[tokio::test]
async fn with_the_sites_own_page_a_missing_path_is_answered_alike_in_the_part_and_outside_it() {
    async fn nothing_here() -> Response {
        let said = [(CACHE_CONTROL, "private, no-store")];
        (StatusCode::NOT_FOUND, said, Html("<h1>Nothing here</h1>")).into_response()
    }
    let wall = Wall::under("/admin", nobody).missing(|_| nothing_here());
    let site = wall.around(routes().fallback(nothing_here));
    // In every header, and where the head alone is asked for as well:
    // the router sends none of the page then, and says how long it is.
    for method in [Method::GET, Method::HEAD, Method::POST] {
        let outside = asked_as(&site, method.clone(), "/qzvkp", None).await;
        for path in ["/admin/qzvkp", "/admin/users"] {
            assert_eq!(
                asked_as(&site, method.clone(), path, None).await,
                outside,
                "{method} {path}"
            );
        }
    }
    let to_head = asked_as(&site, Method::HEAD, "/admin/users", None).await;
    assert_eq!(
        (to_head.body.as_str(), to_head.says("content-length")),
        ("", vec!["21"])
    );
}

#[tokio::test]
async fn a_wall_around_a_router_stands_before_what_the_router_nests() {
    let staff = Router::new().route("/users", get(|| async { "rows" }));
    let nesting = Router::new()
        .route("/", get(|| async { "the shop" }))
        .nest("/admin", staff);
    let site = from_fn(sign_in).layer(Wall::under("/admin", is_staff).around(nesting));
    let missing = asked(&site, "/admin/qzvkp").await;
    is_kept_out(&missing);
    for path in ["/admin/users", "/admin", "/Admin/users"] {
        assert_eq!(asked(&site, path).await, missing, "{path}");
    }
    assert_eq!(
        asked_as(&site, Method::GET, "/admin/users", Some("the-staff"))
            .await
            .body,
        "rows"
    );
    assert_eq!(asked(&site, "/").await.status, StatusCode::OK);
}

#[tokio::test]
async fn a_wall_is_a_layer_for_what_is_built_of_layers_around_a_router() {
    let site = ServiceBuilder::new()
        .layer(from_fn(sign_in))
        .layer(Wall::under("/admin", is_staff))
        .service(routes());
    let missing = asked(&site, "/admin/qzvkp").await;
    is_kept_out(&missing);
    assert_eq!(asked(&site, "/admin/users").await, missing);
    assert_eq!(
        asked_as(&site, Method::GET, "/admin/users", Some("the-staff"))
            .await
            .body,
        "rows"
    );
    assert_eq!(asked(&site, "/").await.status, StatusCode::OK);
}

#[tokio::test]
async fn what_writes_a_path_anew_goes_around_the_wall_too() {
    // Around everything, and as a layer on the router that has the
    // walled site and nothing else.
    let walled = || Wall::under("/admin", is_staff).around(routes());
    let around = NormalizePathLayer::trim_trailing_slash().layer(from_fn(sign_in).layer(walled()));
    let on_the_router = Router::new()
        .fallback_service(walled())
        .layer(from_fn(sign_in))
        .layer(NormalizePathLayer::trim_trailing_slash());
    assert_eq!(
        asked(&routes(), "/health/").await.status,
        StatusCode::NOT_FOUND
    );
    assert_eq!(asked(&around, "/health/").await.body, "well");
    assert_eq!(asked(&on_the_router, "/health/").await.body, "well");
    for path in ["/admin/users/", "/admin/qzvkp/", "/admin/users"] {
        is_kept_out(&asked(&around, path).await);
        is_kept_out(&asked(&on_the_router, path).await);
    }
    assert_eq!(
        asked_as(&around, Method::GET, "/admin/users/", Some("the-staff"))
            .await
            .body,
        "rows"
    );
    assert_eq!(
        asked_as(
            &on_the_router,
            Method::GET,
            "/admin/users/",
            Some("the-staff")
        )
        .await
        .body,
        "rows"
    );
}

// A site may take so many requests at once and no more. A decision that
// waits holds none of those places: whether its request goes on to the
// site is not known yet.
#[tokio::test]
async fn a_decision_that_waits_holds_no_place_of_the_sites() {
    let (decide, decision) = tokio::sync::watch::channel(false);
    let allow = move |_request: Parts| {
        let mut decision = decision.clone();
        async move { decision.wait_for(|made| *made).await.is_ok() }
    };
    let one_at_a_time = ConcurrencyLimitLayer::new(1).layer(routes());
    let site = Wall::under("/admin", allow).layer(one_at_a_time);
    let request = |path: &str| Request::builder().uri(path).body(Body::empty()).unwrap();

    let mut staff = site.clone();
    ServiceExt::<Request>::ready(&mut staff).await.unwrap();
    let waiting = tokio::spawn(staff.call(request("/admin/users")));
    tokio::task::yield_now().await;

    let mut public = site.clone();
    let well = tokio::time::timeout(Duration::from_secs(5), async {
        ServiceExt::<Request>::ready(&mut public).await.unwrap();
        public.call(request("/health")).await.unwrap().status()
    });
    assert_eq!(
        well.await
            .expect("a request outside the part waited for a decision"),
        StatusCode::OK
    );

    decide.send(true).unwrap();
    assert_eq!(waiting.await.unwrap().unwrap().status(), StatusCode::OK);
}

// A router answers a route that is there its own way, after its lookup:
// it says which methods the route takes. A wall behind that lookup is
// answered for a route and not for a name beside it.
#[tokio::test]
#[should_panic(expected = "a wall stands behind a router's lookup of the route")]
async fn a_wall_that_is_added_to_a_router_as_a_layer_answers_nothing_and_says_why() {
    asked(
        &routes().layer(Wall::under("/admin", nobody)),
        "/admin/users",
    )
    .await;
}

#[tokio::test]
#[should_panic(expected = "a wall stands behind a router's lookup of the route")]
async fn a_wall_that_is_added_to_the_routes_alone_answers_nothing_and_says_why() {
    asked(
        &routes().route_layer(Wall::under("/admin", nobody)),
        "/admin/users",
    )
    .await;
}

#[tokio::test]
#[should_panic(expected = "a wall stands behind a router's lookup of the route")]
async fn a_wall_around_what_is_a_route_of_another_router_answers_nothing_and_says_why() {
    let walled = Wall::under("/admin", nobody).around(routes());
    asked(
        &Router::new().route_service("/admin/{*rest}", walled),
        "/admin/users",
    )
    .await;
}

// What a router nests is passed a path without its start, and the part
// is named from the top of the site.
#[tokio::test]
#[should_panic(expected = "or in what a router nests")]
async fn a_wall_in_what_a_router_nests_answers_nothing_and_says_why() {
    let staff = Router::new().route("/users", get(|| async { "rows" }));
    let walled = Router::new().fallback_service(Wall::under("/admin", nobody).around(staff));
    asked(&Router::new().nest("/admin", walled), "/admin/users").await;
}

#[tokio::test]
async fn a_test_is_tried_on_every_place_a_path_stands_at() {
    let maps = Wall::matching(|place| place.ends_with(".js.map"), nobody);
    let site = maps.around(Router::new().fallback(|| async { "the site" }));
    for path in [
        "/assets/app.js.map",
        "/Assets//app.js.map",
        "/assets/app.js.map/../x",
    ] {
        is_kept_out(&asked(&site, path).await);
    }
    assert_eq!(asked(&site, "/assets/app.js").await.status, StatusCode::OK);
}

#[tokio::test]
async fn a_path_deeper_than_paths_are_read_is_kept_wherever_it_leads() {
    let site =
        Wall::under("/admin", nobody).around(Router::new().fallback(|| async { "the site" }));
    assert_eq!(asked(&site, &"/x".repeat(64)).await.status, StatusCode::OK);
    is_kept_out(&asked(&site, &"/x".repeat(65)).await);
    is_kept_out(&asked(&site, &"/x".repeat(4000)).await);
}

#[tokio::test]
async fn the_whole_of_a_site_is_kept_by_naming_its_top() {
    let site = Wall::under("/", nobody).around(routes());
    for path in ["/", "/admin/users", "/qzvkp"] {
        is_kept_out(&asked(&site, path).await);
    }
}

#[test]
fn a_wall_says_what_it_keeps_where_it_is_shown() {
    let shown = format!("{:?}", Wall::under("/Admin/", nobody).around(routes()));
    assert!(shown.contains("under `/admin`"), "{shown}");
}

#[test]
#[should_panic(expected = "the start of a wall's part names nothing")]
fn a_wall_whose_start_is_empty_is_not_made() {
    let _ = Wall::under("", nobody);
}

#[test]
#[should_panic(expected = "the start of a wall's part names nothing")]
fn a_wall_whose_start_is_blank_is_not_made() {
    let _ = Wall::under(" ", nobody);
}

/// Single orders, as a wall's test names them.
fn single_order(place: &str) -> bool {
    place
        .strip_prefix("/orders/")
        .is_some_and(|number| !number.is_empty() && !number.contains('/'))
}

/// A decision that could not be made: the store that knows whose an
/// order is does not answer.
async fn store_is_down(_request: Parts) -> Result<bool, &'static str> {
    Err("the store is down")
}

#[tokio::test]
async fn where_the_decision_could_not_be_had_a_wall_with_a_test_gives_its_owners_own_answer_for_that(
) {
    // Whoever is signed in owns the order, where the store answers.
    async fn its_owner(request: Parts) -> Result<bool, &'static str> {
        Ok(request.headers.contains_key("cookie"))
    }
    // What the owner says where the store could not be asked, with
    // what a page says of caches of its own accord.
    let try_again = |_request: Parts| async {
        let said = [(CACHE_CONTROL, "public, max-age=60")];
        (
            StatusCode::SERVICE_UNAVAILABLE,
            said,
            "try again in a moment",
        )
    };
    let orders = || Router::new().route("/orders/{number}", get(|| async { "the order" }));

    let site = Wall::matching(single_order, store_is_down)
        .undecided(try_again)
        .around(orders());
    let answer = asked(&site, "/orders/17").await;
    assert_eq!(
        (answer.status, answer.body.as_str()),
        (StatusCode::SERVICE_UNAVAILABLE, "try again in a moment")
    );
    assert_eq!(answer.says("cache-control"), ["private, no-store"]);

    // A decision that was made: yes, and no, which is as for an order
    // that is not there.
    let decided = Wall::matching(single_order, its_owner)
        .undecided(try_again)
        .around(orders());
    let owner = Some("session=of-a-customer");
    let let_in = asked_as(&decided, Method::GET, "/orders/17", owner).await;
    assert_eq!(let_in.body, "the order");
    is_kept_out(&asked(&decided, "/orders/17").await);

    // With no answer for it, a decision that could not be made keeps
    // the caller out, as ever.
    let bare = Wall::matching(single_order, store_is_down).around(orders());
    is_kept_out(&asked(&bare, "/orders/17").await);
}

#[test]
#[should_panic(expected = "for a wall with a test")]
fn an_answer_for_a_decision_that_could_not_be_had_is_not_taken_under_a_part() {
    let _ = Wall::under("/admin", nobody)
        .undecided(|_request: Parts| async { StatusCode::SERVICE_UNAVAILABLE });
}
