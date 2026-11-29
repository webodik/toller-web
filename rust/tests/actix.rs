//! The wall for actix-web, before an application's routes.
#![cfg(feature = "actix")]

use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;

use actix_web::body::MessageBody;
use actix_web::dev::{Service, ServiceRequest, ServiceResponse};
use actix_web::http::header::CACHE_CONTROL;
use actix_web::http::{Method, StatusCode};
use actix_web::middleware::{from_fn, Next};
use actix_web::test::{call_service, init_service, read_body, TestRequest};
use actix_web::{web, App, Error, HttpMessage, HttpRequest, HttpResponse};
use site_paths::actix::Wall;

/// What a small site's sign-in leaves on a request: who its caller is.
struct Signed(&'static str);

/// The small site's own decision of who is let into the staff's part.
async fn is_staff(request: HttpRequest) -> bool {
    request
        .headers()
        .get("x-signed-in-as")
        .is_some_and(|who| who == "staff")
}

async fn nobody(_request: HttpRequest) -> bool {
    false
}

/// A small site's routes: a page for everybody, and two routes of the
/// staff's, one of them with a parameter.
fn routes(site: &mut web::ServiceConfig) {
    site.route("/", web::get().to(|| async { "the shop" }))
        .route("/admin/users", web::get().to(|| async { "rows" }))
        .route("/admin/{tenant}/users", web::get().to(|| async { "rows" }));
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
}

async fn asked_as<S, B>(site: &S, method: Method, path: &str, who: Option<&str>) -> Answer
where
    S: Service<actix_http::Request, Response = ServiceResponse<B>, Error = Error>,
    B: MessageBody,
{
    let mut request = TestRequest::with_uri(path).method(method);
    if let Some(who) = who {
        request = request.insert_header(("x-signed-in-as", who));
    }
    let answer = call_service(site, request.to_request()).await;
    let said = answer.headers().iter();
    let mut headers: Vec<_> = said
        .map(|(name, value)| (name.to_string(), value.to_str().unwrap().to_owned()))
        .collect();
    headers.sort();
    let status = answer.status();
    Answer {
        status,
        headers,
        body: String::from_utf8(read_body(answer).await.to_vec()).unwrap(),
    }
}

async fn asked<S, B>(site: &S, path: &str) -> Answer
where
    S: Service<actix_http::Request, Response = ServiceResponse<B>, Error = Error>,
    B: MessageBody,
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

#[actix_web::test]
async fn whoever_is_kept_out_is_answered_alike_whether_a_route_is_there_or_not() {
    // With no wall the router finds a route by a letter that is written
    // as an escape.
    let open = init_service(App::new().configure(routes)).await;
    assert_eq!(asked(&open, "/%61dmin/users").await.body, "rows");

    let asked_of_the_wall = Arc::new(AtomicUsize::new(0));
    let counted = Arc::clone(&asked_of_the_wall);
    let wall = Wall::under("/admin", move |request| {
        counted.fetch_add(1, Ordering::Relaxed);
        is_staff(request)
    });
    let site = init_service(App::new().configure(routes).wrap(wall)).await;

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
                asked_as(&site, method.clone(), path, Some("customer")).await,
                missing,
                "a customer, {method} {path}"
            );
        }
        asks += 1 + within.len() * 2;
    }
    assert_eq!(asked(&site, "/admin/qzvkp").await.body, "");

    // The staff go on to the routes.
    for path in ["/admin/users", "/admin/x/users"] {
        let rows = asked_as(&site, Method::GET, path, Some("staff")).await;
        assert_eq!(
            (rows.status, rows.says("cache-control"), rows.body.as_str()),
            (StatusCode::OK, vec![], "rows"),
            "{path}"
        );
    }
    assert_eq!(asked_of_the_wall.load(Ordering::Relaxed), asks + 3);

    // The rest of the site is as it was, and nothing is asked of the
    // decision for it. What only begins like the part is none of it.
    assert_eq!(asked(&site, "/").await, asked(&open, "/").await);
    assert_eq!(
        asked(&site, "/administrators").await,
        asked(&open, "/administrators").await
    );
    assert_eq!(
        asked(&site, "/administrators").await.says("cache-control"),
        Vec::<&str>::new()
    );
    assert_eq!(asked_of_the_wall.load(Ordering::Relaxed), asks + 3);
}

#[actix_web::test]
async fn the_decision_is_given_what_the_middleware_before_the_wall_left_on_the_request() {
    // A sign-in, as a middleware of the site's own. It is wrapped after
    // the wall, and so runs before it.
    async fn sign_in(
        request: ServiceRequest,
        next: Next<impl MessageBody>,
    ) -> Result<ServiceResponse<impl MessageBody>, Error> {
        if request
            .headers()
            .get("cookie")
            .is_some_and(|sent| sent == "session=of-the-staff")
        {
            request.extensions_mut().insert(Signed("staff"));
        }
        next.call(request).await
    }
    let allow = |request: HttpRequest| async move {
        // A decision may wait for what it asks.
        actix_web::rt::task::yield_now().await;
        request
            .extensions()
            .get::<Signed>()
            .is_some_and(|signed| signed.0 == "staff")
    };
    let site = init_service(
        App::new()
            .configure(routes)
            .wrap(Wall::under("/admin", allow))
            .wrap(from_fn(sign_in)),
    )
    .await;

    is_kept_out(&asked(&site, "/admin/users").await);
    let staff =
        TestRequest::with_uri("/admin/users").insert_header(("cookie", "session=of-the-staff"));
    let rows = call_service(&site, staff.to_request()).await;
    assert_eq!(rows.status(), StatusCode::OK);
    assert_eq!(read_body(rows).await, "rows");
}

#[actix_web::test]
async fn an_answer_of_the_sites_own_is_given_where_there_is_one_and_no_cache_may_keep_it() {
    // The site's page for a path it does not have says otherwise of
    // caches.
    let page = |request: HttpRequest| async move {
        HttpResponse::NotFound()
            .insert_header((CACHE_CONTROL, "public, max-age=60"))
            .content_type("text/html; charset=utf-8")
            .body(format!("nothing at {}", request.path()))
    };
    let site = init_service(
        App::new()
            .configure(routes)
            .wrap(Wall::under("/admin", nobody).missing(page)),
    )
    .await;

    let answer = asked(&site, "/admin/users").await;
    is_kept_out(&answer);
    assert_eq!(answer.says("content-type"), ["text/html; charset=utf-8"]);
    assert_eq!(answer.body, "nothing at /admin/users");
}

#[actix_web::test]
async fn a_wall_around_a_scope_stands_before_every_path_that_comes_to_the_scope() {
    let staff = web::scope("/admin")
        .route("/users", web::get().to(|| async { "rows" }))
        .wrap(Wall::under("/admin", is_staff));
    let site = init_service(
        App::new()
            .route("/", web::get().to(|| async { "the shop" }))
            .service(staff),
    )
    .await;
    for method in [Method::GET, Method::HEAD, Method::OPTIONS, Method::POST] {
        let missing = asked_as(&site, method.clone(), "/admin/qzvkp", None).await;
        is_kept_out(&missing);
        for path in ["/admin/users", "/admin", "/admin/", "/%61dmin/users"] {
            assert_eq!(
                asked_as(&site, method.clone(), path, None).await,
                missing,
                "{method} {path}"
            );
        }
    }
    assert_eq!(
        asked_as(&site, Method::GET, "/admin/users", Some("staff"))
            .await
            .body,
        "rows"
    );
    assert_eq!(asked(&site, "/").await.status, StatusCode::OK);
}

// A route in a scope is named from where the scope is, and a part is
// named from the top of the site. A wall whose part nothing that comes
// to its scope is in would keep nothing, and say nothing.
#[actix_web::test]
#[should_panic(expected = "is around the scope at `/admin`, which nothing of that part comes to")]
async fn a_wall_around_a_scope_that_nothing_of_its_part_comes_to_answers_nothing_and_says_why() {
    let staff = web::scope("/admin")
        .route("/users", web::get().to(|| async { "rows" }))
        .wrap(Wall::under("/users", nobody));
    asked(
        &init_service(App::new().service(staff)).await,
        "/admin/users",
    )
    .await;
}

#[actix_web::test]
#[should_panic(
    expected = "is around the scope at `/v1/admin`, which nothing of that part comes to"
)]
async fn a_wall_around_a_scope_in_a_scope_is_named_from_the_top_of_the_site_too() {
    let staff = web::scope("/admin")
        .route("/users", web::get().to(|| async { "rows" }))
        .wrap(Wall::under("/admin", nobody));
    asked(
        &init_service(App::new().service(web::scope("/v1").service(staff))).await,
        "/v1/admin/users",
    )
    .await;
}

#[actix_web::test]
async fn a_wall_around_a_scope_keeps_a_part_that_the_scope_is_in_or_that_is_in_the_scope() {
    let staff = |wall: Wall| {
        let scope = web::scope("/admin").route("/users", web::get().to(|| async { "rows" }));
        let scope = scope.route("/open", web::get().to(|| async { "open" }));
        App::new().service(web::scope("/v1").service(scope.wrap(wall)))
    };
    for start in ["/v1/admin", "/v1", "/", "/V1/Admin/"] {
        let site = init_service(staff(Wall::under(start, nobody))).await;
        is_kept_out(&asked(&site, "/v1/admin/users").await);
        is_kept_out(&asked(&site, "/v1/admin/qzvkp").await);
    }
    // A part within the scope: the rest of the scope is as it was.
    let site = init_service(staff(Wall::under("/v1/admin/users", nobody))).await;
    is_kept_out(&asked(&site, "/v1/admin/users").await);
    assert_eq!(asked(&site, "/v1/admin/open").await.body, "open");
}

// A server makes its application anew for each of its workers, and what
// makes it is passed from one to the other.
#[test]
fn a_wall_is_made_once_and_copied_into_each_workers_application() {
    fn passed_between_workers<T: Clone + Send + Sync + 'static>(_: &T) {}
    let wall =
        Wall::under("/admin", is_staff).missing(|_| async { HttpResponse::NotFound().finish() });
    passed_between_workers(&wall);
    let shown = format!("{wall:?}");
    assert!(shown.contains("under `/admin`"), "{shown}");
}

#[actix_web::test]
async fn a_test_is_tried_on_every_place_a_path_stands_at() {
    let maps = Wall::matching(|place| place.ends_with(".js.map"), nobody);
    let site = init_service(
        App::new()
            .default_service(web::to(|| async { "the site" }))
            .wrap(maps),
    )
    .await;
    for path in [
        "/assets/app.js.map",
        "/Assets//app.js.map",
        "/assets/app.js.map/../x",
    ] {
        is_kept_out(&asked(&site, path).await);
    }
    assert_eq!(asked(&site, "/assets/app.js").await.status, StatusCode::OK);
}

#[actix_web::test]
async fn a_path_deeper_than_paths_are_read_is_kept_wherever_it_leads() {
    let site = init_service(
        App::new()
            .default_service(web::to(|| async { "the site" }))
            .wrap(Wall::under("/admin", nobody)),
    )
    .await;
    assert_eq!(asked(&site, &"/x".repeat(64)).await.status, StatusCode::OK);
    is_kept_out(&asked(&site, &"/x".repeat(65)).await);
    is_kept_out(&asked(&site, &"/x".repeat(4000)).await);
}

#[actix_web::test]
async fn the_whole_of_a_site_is_kept_by_naming_its_top() {
    let site = init_service(App::new().configure(routes).wrap(Wall::under("/", nobody))).await;
    for path in ["/", "/admin/users", "/qzvkp"] {
        is_kept_out(&asked(&site, path).await);
    }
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
async fn store_is_down(_request: HttpRequest) -> Result<bool, &'static str> {
    Err("the store is down")
}

#[actix_web::test]
async fn where_the_decision_could_not_be_had_a_wall_with_a_test_gives_its_owners_own_answer_for_that(
) {
    // Whoever is signed in owns the order, where the store answers.
    async fn its_owner(request: HttpRequest) -> Result<bool, &'static str> {
        Ok(request.headers().contains_key("x-signed-in-as"))
    }
    // What the owner says where the store could not be asked, with
    // what a page says of caches of its own accord.
    let try_again = |_request: HttpRequest| async {
        HttpResponse::ServiceUnavailable()
            .insert_header((CACHE_CONTROL, "public, max-age=60"))
            .body("try again in a moment")
    };
    fn orders(site: &mut web::ServiceConfig) {
        site.route("/orders/{number}", web::get().to(|| async { "the order" }));
    }

    let down = Wall::matching(single_order, store_is_down).undecided(try_again);
    let site = init_service(App::new().configure(orders).wrap(down)).await;
    let answer = asked(&site, "/orders/17").await;
    assert_eq!(
        (answer.status, answer.body.as_str()),
        (StatusCode::SERVICE_UNAVAILABLE, "try again in a moment")
    );
    assert_eq!(answer.says("cache-control"), ["private, no-store"]);

    // A decision that was made: yes, and no, which is as for an order
    // that is not there.
    let decided = Wall::matching(single_order, its_owner).undecided(try_again);
    let site = init_service(App::new().configure(orders).wrap(decided)).await;
    let owner = Some("customer");
    let let_in = asked_as(&site, Method::GET, "/orders/17", owner).await;
    assert_eq!(let_in.body, "the order");
    is_kept_out(&asked(&site, "/orders/17").await);

    // With no answer for it, a decision that could not be made keeps
    // the caller out, as ever.
    let bare = Wall::matching(single_order, store_is_down);
    let site = init_service(App::new().configure(orders).wrap(bare)).await;
    is_kept_out(&asked(&site, "/orders/17").await);
}

#[test]
#[should_panic(expected = "for a wall with a test")]
fn an_answer_for_a_decision_that_could_not_be_had_is_not_taken_under_a_part() {
    let _ = Wall::under("/admin", nobody)
        .undecided(|_request: HttpRequest| async { HttpResponse::ServiceUnavailable().finish() });
}
