//! A wall before a real server of each framework it is for, asked over
//! a connection and by the one check there is.
//!
//! The check is the command of the package `site-paths` at npm. The
//! tests that run it are left out unless they are asked for, and then
//! `SITE_PATHS_CHECK` names the command, with its version, so that the
//! tests fetch and run nothing by themselves:
//!
//! ```sh
//! SITE_PATHS_CHECK="npx --yes --package site-paths@0.1.11 site-paths-check" cargo test --all-features -- --include-ignored
//! ```
#![cfg(any(feature = "axum", feature = "actix"))]

/// The examples that are beside this package, which sign their callers
/// in to a session.
#[cfg(feature = "actix")]
#[allow(dead_code)]
#[path = "../examples/actix.rs"]
mod example_on_actix;
#[cfg(feature = "axum")]
#[allow(dead_code)]
#[path = "../examples/axum.rs"]
mod example_on_axum;

use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::process::Command;

/// What the staff and two customers of the small sites send, as a
/// site's sign-in would leave it in a cookie.
const STAFF: &str = "session=of-the-staff";
const CUSTOMER: &str = "session=of-a-customer";
const OTHER: &str = "session=of-another-customer";

/// An order of each customer's: its number, whose it is, and what its
/// page says.
const ORDERS: [(&str, &str, &str); 2] = [("17", "customer", "A-1042"), ("18", "another", "B-2001")];

/// Numbers that no order has.
const NO_ORDERS: [&str; 2] = ["/orders/990001", "/orders/990002"];

/// Other ways to write the address of one customer's order, and what
/// lies below it. Whoever may not read the order is answered with it at
/// none of them.
const SPELLED_ORDERS: [&str; 9] = [
    "/Orders/17",
    "/orders//17",
    "/orders/17/",
    "/orders/17/items",
    "/orders/17;v=1",
    "/orders/18/../17",
    "/orders/18%2F..%2F17",
    "/orders/017",
    "/orders/%31%37",
];

/// Two of the staff's routes that every small site has.
const ROUTES: [&str; 2] = ["/admin/users", "/admin/export.csv"];

/// Other spellings of the staff's routes, and dots where a route has a
/// parameter, written as a browser would not write them. The last two
/// are asked with the whole address, as a proxy is asked: a server
/// finds the route by the path in it all the same.
const SPELLED: [&str; 10] = [
    "http://shop.internal/admin/users",
    "http://shop.internal/admin/%2e%2e/users",
    "//admin/users",
    "/Admin/users",
    "/admin/..",
    "/admin/%2e%2e",
    "/admin/%2e%2e/users",
    "/admin/.%2E/users",
    "/admin/..;/users",
    "/x/../admin/%2e%2e/users",
];

/// Who a request's cookie makes its caller: the staff, a customer,
/// another customer, or nobody.
fn who(cookie: Option<&[u8]>) -> &'static str {
    match cookie {
        Some(sent) if sent == STAFF.as_bytes() => "staff",
        Some(sent) if sent == CUSTOMER.as_bytes() => "customer",
        Some(sent) if sent == OTHER.as_bytes() => "another",
        _ => "",
    }
}

/// Whether a place is a single order's, and not the list at /orders.
fn single_order(place: &str) -> bool {
    let below = place.strip_prefix("/orders/");
    below.is_some_and(|rest| !rest.is_empty() && !rest.contains('/'))
}

/// What an order's page answers, or nothing where no order has the
/// number. The weak spot of the small sites: it asks whether somebody is
/// signed in, and not whose the order is.
fn order_for(who: &str, number: &str) -> Option<(u16, String)> {
    let (_, _, reference) = ORDERS.iter().find(|(has, _, _)| *has == number)?;
    Some(match who {
        "" => (401, "sign in".to_owned()),
        _ => (200, format!("order {reference}")),
    })
}

/// The site's rule for a single order: its owner reads it, and the
/// staff. It says yes only to a path as the order's route reads it, so
/// that any other spelling of one is kept from whoever may not read the
/// order.
fn may_read(who: &str, path: &str) -> bool {
    let Some(number) = path.strip_prefix("/orders/") else {
        return false;
    };
    let its =
        |(has, owner, _): &(&str, &str, &str)| *has == number && (who == "staff" || who == *owner);
    ORDERS.iter().any(its)
}

/// What a site answered a request with: the status, the body, and what
/// is said of caches and of where to go, each as often as it is said.
#[derive(Debug, PartialEq)]
struct Answer {
    status: u16,
    body: String,
    caches: Vec<String>,
    onward: Vec<String>,
}

/// Sends a site a request exactly as it is written here, and gives the
/// head of the answer and its body.
fn sent(site: SocketAddr, request: &str) -> (String, String) {
    let mut connection = TcpStream::connect(site).unwrap();
    connection.write_all(request.as_bytes()).unwrap();
    let mut answer = String::new();
    connection.read_to_string(&mut answer).unwrap();
    let (head, body) = answer
        .split_once("\r\n\r\n")
        .unwrap_or_else(|| panic!("{request}: {answer:?}"));
    (head.to_owned(), body.to_owned())
}

/// Every value an answer's head has for a header.
fn said(head: &str, name: &str) -> Vec<String> {
    let named = head
        .lines()
        .skip(1)
        .filter_map(|line| line.split_once(": "));
    let found = named.filter(|(header, _)| header.eq_ignore_ascii_case(name));
    found.map(|(_, value)| value.to_owned()).collect()
}

/// Asks a site for a path exactly as it is written here, which no
/// client that tidies an address would send.
fn asked(site: SocketAddr, path: &str, cookie: Option<&str>) -> Answer {
    let cookie = cookie
        .map(|sent| format!("Cookie: {sent}\r\n"))
        .unwrap_or_default();
    let (head, body) = sent(
        site,
        &format!("GET {path} HTTP/1.1\r\nHost: {site}\r\nConnection: close\r\n{cookie}\r\n"),
    );
    let status = head.split(' ').nth(1).unwrap().parse().unwrap();
    assert!(
        said(&head, "transfer-encoding").is_empty(),
        "{path}: an answer in chunks is not read here"
    );
    Answer {
        status,
        body,
        caches: said(&head, "cache-control"),
        onward: said(&head, "location"),
    }
}

/// Signs in to a site that has a sign-in, and gives the cookie of the
/// session it answers with.
fn signed_in(site: SocketAddr, name: &str, password: &str) -> String {
    let form = format!("name={name}&password={}", password.replace(' ', "+"));
    let head = format!("POST /sign-in HTTP/1.1\r\nHost: {site}\r\nConnection: close\r\nContent-Type: application/x-www-form-urlencoded\r\nContent-Length: {}\r\n\r\n", form.len());
    let (head, _) = sent(site, &(head + &form));
    let cookies = said(&head, "set-cookie");
    let session = cookies
        .first()
        .unwrap_or_else(|| panic!("{name} was given no session: {head}"));
    session.split(';').next().unwrap().to_owned()
}

/// Runs the check against a site, as a stranger, a customer and the
/// staff, each by the cookie given: how it ended and what it said.
fn check(site: SocketAddr, staff: &str, customer: &str) -> (i32, String) {
    let named = std::env::var("SITE_PATHS_CHECK").unwrap_or_default();
    let mut command = named.split_whitespace();
    let program = command
        .next()
        .expect("SITE_PATHS_CHECK names no command of the check");
    let mut run = Command::new(program);
    run.args(command)
        .args([
            "--url",
            &format!("http://{site}"),
            "--under",
            "/admin",
            "--customer-can",
            "/account",
        ])
        .args(["--rounds", "8", "--timing", "warn"])
        .args(ROUTES.iter().flat_map(|route| ["--has", route]))
        .env("WALL_STAFF", format!("cookie: {staff}"))
        .env("WALL_CUSTOMER", format!("cookie: {customer}"));
    let ended = run.output().expect("the check could not be run");
    let said = String::from_utf8_lossy(&ended.stdout) + String::from_utf8_lossy(&ended.stderr);
    (ended.status.code().unwrap_or(-1), said.into_owned())
}

/// Runs the check at one customer's order, held against numbers no
/// order has: its owner as the caller who is let in, the other customer
/// as the one who is not.
fn check_at_an_order(site: SocketAddr, number: &str, owner: &str, other: &str) -> (i32, String) {
    let named = std::env::var("SITE_PATHS_CHECK").unwrap_or_default();
    let mut command = named.split_whitespace();
    let program = command
        .next()
        .expect("SITE_PATHS_CHECK names no command of the check");
    let (_, _, reference) = ORDERS.iter().find(|(has, _, _)| *has == number).unwrap();
    let mut run = Command::new(program);
    run.args(command)
        .args(["--url", &format!("http://{site}"), "--under", "/orders"])
        .args(["--customer-can", "/account"])
        .args(["--rounds", "8", "--timing", "warn"])
        .args(["--has", &format!("/orders/{number}"), "--shows", reference])
        .args(NO_ORDERS.iter().flat_map(|name| ["--has-not", name]))
        .env("WALL_STAFF", format!("cookie: {owner}"))
        .env("WALL_CUSTOMER", format!("cookie: {other}"));
    let ended = run.output().expect("the check could not be run");
    let said = String::from_utf8_lossy(&ended.stdout) + String::from_utf8_lossy(&ended.stderr);
    (ended.status.code().unwrap_or(-1), said.into_owned())
}

/// What has to hold of any site behind a wall for single orders: only
/// its owner and the staff are answered at one, and the list is the
/// site's.
fn keeps_single_orders(site: SocketAddr) {
    // Another customer and a stranger are answered at an order as at a
    // number no order has, and no cache between may keep it.
    for caller in [Some(OTHER), None] {
        let missing = asked(site, NO_ORDERS[0], caller);
        assert_eq!(
            (missing.status, &missing.caches, &missing.onward),
            (404, &vec!["private, no-store".to_owned()], &vec![])
        );
        assert_eq!(asked(site, "/orders/17", caller), missing, "{caller:?}");
    }
    // Each owner is answered with their own order, and so are the staff.
    for (path, caller, said) in [
        ("/orders/17", CUSTOMER, "order A-1042"),
        ("/orders/18", OTHER, "order B-2001"),
        ("/orders/17", STAFF, "order A-1042"),
    ] {
        let order = asked(site, path, Some(caller));
        assert_eq!((order.status, order.body.as_str()), (200, said), "{path}");
    }
    // The owner at a number no order has is answered as anybody is there.
    assert_eq!(
        asked(site, NO_ORDERS[0], Some(CUSTOMER)),
        asked(site, NO_ORDERS[0], Some(OTHER))
    );
    // However an order's address is written, whoever may not read the
    // order is told that nothing is there. Its owner and the staff are
    // answered with that order or told the same: never with another
    // order.
    for path in SPELLED_ORDERS {
        for caller in [Some(OTHER), None] {
            let got = asked(site, path, caller);
            assert!(
                got.status == 404 && !got.body.contains("order "),
                "{path}: {got:?}"
            );
        }
        for caller in [CUSTOMER, STAFF] {
            let got = asked(site, path, Some(caller));
            let its_own = got.status == 200 && got.body == "order A-1042";
            assert!(
                (got.status == 404 || its_own) && !got.body.contains("B-2001"),
                "{path}: {got:?}"
            );
        }
    }
    // The list of one's own orders is the site's, and not the wall's.
    let list = asked(site, "/orders", Some(CUSTOMER));
    assert_eq!((list.status, list.body.as_str()), (200, "your orders"));
    assert_eq!(asked(site, "/orders", None).status, 401);
}

/// Behind a wall for single orders the check finds nothing that tells,
/// whichever customer asks, and writes nothing an order says.
fn passes_the_check_at_an_order(site: SocketAddr) {
    for (number, owner, other) in [("17", CUSTOMER, OTHER), ("18", OTHER, CUSTOMER)] {
        let (ended, said) = check_at_an_order(site, number, owner, other);
        assert_eq!(ended, 0, "the check ended with {ended}:\n{said}");
        let shown =
            format!("what the staff are answered at /orders/{number} shows what it was said to");
        assert!(said.contains(&shown), "{said}");
        let (_, _, reference) = ORDERS.iter().find(|(has, _, _)| *has == number).unwrap();
        assert!(!said.contains(reference), "{said}");
    }
}

/// The check finds a site that serves an order to whoever asks.
fn fails_the_check_at_an_order(site: SocketAddr) {
    let (ended, said) = check_at_an_order(site, "17", CUSTOMER, OTHER);
    let served = "a customer is answered 200 at /orders/17: it is served to whoever asks";
    assert!(
        ended == 1 && said.contains(served),
        "the check ended with {ended}:\n{said}"
    );
}

/// What has to hold of any site behind a wall: whoever is kept out is
/// answered alike, there or not, and the rest of the site is as it was.
fn keeps_its_part(site: SocketAddr, staff: &str, customer: &str) {
    // A route that is there, a name that is not, another spelling, and
    // dots where a route has a parameter are all answered alike, and no
    // cache between may keep what a caller who is kept out got.
    let missing = asked(site, "/admin/qzvkp", None);
    assert_eq!(
        (missing.status, &missing.caches, &missing.onward),
        (404, &vec!["private, no-store".to_owned()], &vec![])
    );
    for path in ["/admin/users", "/admin/x/users"]
        .into_iter()
        .chain(SPELLED)
    {
        assert_eq!(asked(site, path, None), missing, "{path}");
    }
    assert_eq!(
        asked(site, "/admin/users", Some(customer)),
        missing,
        "a customer"
    );
    // The staff go on to the routes, and the rest of the site is as it was.
    for path in ["/admin/users", "/admin/x/users"] {
        let rows = asked(site, path, Some(staff));
        assert_eq!(
            (rows.status, rows.body.as_str()),
            (200, "rows"),
            "the staff at {path}"
        );
    }
    let page = asked(site, "/", None);
    assert_eq!((page.status, page.body.as_str()), (200, "the shop"));
}

/// Behind a wall the check finds nothing that tells, and gives what it
/// said.
fn passes_the_check(site: SocketAddr, staff: &str, customer: &str) -> String {
    let (ended, said) = check(site, staff, customer);
    assert_eq!(ended, 0, "the check ended with {ended}:\n{said}");
    said
}

/// The check finds a site that tells which routes its part has.
fn fails_the_check(site: SocketAddr) {
    let (ended, said) = check(site, STAFF, CUSTOMER);
    assert!(
        ended == 1 && said.contains("FAIL"),
        "the check ended with {ended}:\n{said}"
    );
}

/// What the check says where an answer in the part and the site's own
/// for a missing path can be told apart.
const TOLD_APART: &str = "can tell that something is kept";

/// Why a test is left out unless it is asked for.
macro_rules! asks_the_check {
    () => {
        "runs the check that SITE_PATHS_CHECK names"
    };
}

#[cfg(feature = "axum")]
mod on_axum {
    use std::net::SocketAddr;

    use axum::extract::Path;
    use axum::http::header::{CACHE_CONTROL, COOKIE};
    use axum::http::request::Parts;
    use axum::http::{HeaderMap, StatusCode};
    use axum::response::{IntoResponse, Response};
    use axum::routing::get;
    use axum::Router;
    use site_paths::axum::Wall;

    use super::example_on_axum as example;
    use super::{
        asked, fails_the_check, fails_the_check_at_an_order, keeps_its_part, keeps_single_orders,
        may_read, order_for, passes_the_check, passes_the_check_at_an_order, signed_in,
        single_order, who, CUSTOMER, STAFF, TOLD_APART,
    };

    fn caller(headers: &HeaderMap) -> &'static str {
        who(headers.get(COOKIE).map(|sent| sent.as_bytes()))
    }

    async fn is_staff(request: Parts) -> bool {
        caller(&request.headers) == "staff"
    }

    /// The site's rule for a single order, asked with the path as the
    /// order's route reads it.
    async fn may_read_order(request: Parts) -> bool {
        may_read(caller(&request.headers), request.uri.path())
    }

    async fn orders(headers: HeaderMap) -> Response {
        match caller(&headers) {
            "" => (StatusCode::UNAUTHORIZED, "sign in").into_response(),
            _ => "your orders".into_response(),
        }
    }

    async fn order(Path(number): Path<String>, headers: HeaderMap) -> Response {
        match order_for(caller(&headers), &number) {
            Some((status, said)) => (StatusCode::from_u16(status).unwrap(), said).into_response(),
            None => StatusCode::NOT_FOUND.into_response(),
        }
    }

    async fn account(headers: HeaderMap) -> Response {
        match caller(&headers) {
            "" => (StatusCode::UNAUTHORIZED, "sign in").into_response(),
            _ => "your account".into_response(),
        }
    }

    /// A route of the staff's: rows for the staff, and no for anybody
    /// else, signed in or not.
    async fn staff_only(headers: HeaderMap) -> Response {
        match caller(&headers) {
            "staff" => "rows".into_response(),
            "customer" | "another" => (StatusCode::FORBIDDEN, "no").into_response(),
            _ => (StatusCode::UNAUTHORIZED, "no").into_response(),
        }
    }

    /// The site's own page for a path it does not have, which says of
    /// caches what a wall says.
    async fn nothing_here() -> Response {
        (
            StatusCode::NOT_FOUND,
            [(CACHE_CONTROL, "private, no-store")],
            "no such page",
        )
            .into_response()
    }

    fn routes() -> Router {
        Router::new()
            .route("/", get(|| async { "the shop" }))
            .route("/account", get(account))
            .route("/admin/users", get(staff_only))
            .route("/admin/export.csv", get(staff_only))
            .route("/admin/{tenant}/users", get(staff_only))
            .route("/orders", get(orders))
            .route("/orders/{number}", get(order))
    }

    /// Serves a site on a port of its own for as long as the tests run.
    fn served(site: Router) -> SocketAddr {
        let (tell, told) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            let alone = tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
                .unwrap();
            alone.block_on(async move {
                let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
                tell.send(listener.local_addr().unwrap()).unwrap();
                axum::serve(listener, site).await.unwrap();
            });
        });
        told.recv().unwrap()
    }

    /// A router that has the walled site and nothing else is served as
    /// any router is.
    fn walled() -> Router {
        Router::new().fallback_service(Wall::under("/admin", is_staff).around(routes()))
    }

    /// The same, with a wall for single orders around it, which asks
    /// the site's rule for whose an order is.
    fn walled_at_orders() -> Router {
        let single_orders = Wall::matching(single_order, may_read_order);
        Router::new().fallback_service(single_orders.around(walled()))
    }

    /// The site's own page answers in the part and outside it.
    fn walled_with_its_own_page() -> Router {
        let wall = Wall::under("/admin", is_staff).missing(|_| nothing_here());
        Router::new().fallback_service(wall.around(routes().fallback(nothing_here)))
    }

    #[test]
    fn behind_the_wall_whoever_is_kept_out_is_answered_alike() {
        keeps_its_part(served(walled()), STAFF, CUSTOMER);
    }

    #[test]
    #[ignore = asks_the_check!()]
    fn behind_the_wall_the_check_finds_nothing_that_tells() {
        passes_the_check(served(walled()), STAFF, CUSTOMER);
    }

    #[test]
    fn with_the_sites_own_page_a_missing_path_is_answered_alike_in_the_part_and_outside_it() {
        let site = served(walled_with_its_own_page());
        keeps_its_part(site, STAFF, CUSTOMER);
        assert_eq!(
            asked(site, "/admin/qzvkp", None),
            asked(site, "/qzvkp", None)
        );
    }

    #[test]
    #[ignore = asks_the_check!()]
    fn with_the_sites_own_page_the_check_finds_nothing_that_shows_a_part_is_kept() {
        let said = passes_the_check(served(walled_with_its_own_page()), STAFF, CUSTOMER);
        assert!(!said.contains(TOLD_APART), "{said}");
    }

    #[test]
    #[ignore = asks_the_check!()]
    fn with_no_wall_the_check_fails() {
        fails_the_check(served(routes()));
    }

    #[test]
    fn behind_a_wall_for_single_orders_only_its_owner_and_the_staff_are_answered_at_one() {
        keeps_single_orders(served(walled_at_orders()));
    }

    #[test]
    #[ignore = asks_the_check!()]
    fn behind_a_wall_for_single_orders_the_check_finds_nothing_that_tells_whichever_customer_asks()
    {
        passes_the_check_at_an_order(served(walled_at_orders()));
    }

    #[test]
    #[ignore = asks_the_check!()]
    fn with_no_wall_the_check_fails_at_an_order() {
        fails_the_check_at_an_order(served(routes()));
    }

    // The staff and a customer sign in with a name and a password, and
    // the wall's decision reads the session that the sign-in keeps.
    #[test]
    fn the_example_with_a_session_keeps_its_part() {
        let site = served(example::shop());
        let (staff, customer) = (
            signed_in(site, "ada", "correct horse"),
            signed_in(site, "bob", "battery staple"),
        );
        keeps_its_part(site, &staff, &customer);
        // Nobody is one of the staff by saying so.
        let said = asked(site, "/admin/users", Some("role=staff"));
        assert_eq!(said, asked(site, "/admin/qzvkp", None));
    }

    #[test]
    #[ignore = asks_the_check!()]
    fn the_example_with_a_session_passes_the_check() {
        let site = served(example::shop());
        let (staff, customer) = (
            signed_in(site, "ada", "correct horse"),
            signed_in(site, "bob", "battery staple"),
        );
        passes_the_check(site, &staff, &customer);
    }
}

#[cfg(feature = "actix")]
mod on_actix {
    use std::net::SocketAddr;

    use actix_web::cookie::Key;
    use actix_web::http::header::{CACHE_CONTROL, COOKIE};
    use actix_web::{web, App, HttpRequest, HttpResponse, HttpServer};
    use site_paths::actix::Wall;

    use super::example_on_actix as example;
    use super::{
        asked, fails_the_check, fails_the_check_at_an_order, keeps_its_part, keeps_single_orders,
        may_read, order_for, passes_the_check, passes_the_check_at_an_order, signed_in,
        single_order, who, CUSTOMER, STAFF, TOLD_APART,
    };

    fn caller(request: &HttpRequest) -> &'static str {
        who(request.headers().get(COOKIE).map(|sent| sent.as_bytes()))
    }

    async fn is_staff(request: HttpRequest) -> bool {
        caller(&request) == "staff"
    }

    /// The site's rule for a single order, asked with the path as the
    /// order's route reads it.
    async fn may_read_order(request: HttpRequest) -> bool {
        may_read(caller(&request), request.path())
    }

    async fn orders(request: HttpRequest) -> HttpResponse {
        match caller(&request) {
            "" => HttpResponse::Unauthorized().body("sign in"),
            _ => HttpResponse::Ok().body("your orders"),
        }
    }

    async fn order(request: HttpRequest, number: web::Path<String>) -> HttpResponse {
        match order_for(caller(&request), &number) {
            Some((401, said)) => HttpResponse::Unauthorized().body(said),
            Some((_, said)) => HttpResponse::Ok().body(said),
            None => HttpResponse::NotFound().finish(),
        }
    }

    async fn account(request: HttpRequest) -> HttpResponse {
        match caller(&request) {
            "" => HttpResponse::Unauthorized().body("sign in"),
            _ => HttpResponse::Ok().body("your account"),
        }
    }

    /// A route of the staff's: rows for the staff, and no for anybody
    /// else, signed in or not.
    async fn staff_only(request: HttpRequest) -> HttpResponse {
        match caller(&request) {
            "staff" => HttpResponse::Ok().body("rows"),
            "customer" | "another" => HttpResponse::Forbidden().body("no"),
            _ => HttpResponse::Unauthorized().body("no"),
        }
    }

    /// The site's own page for a path it does not have, which says of
    /// caches what a wall says.
    async fn nothing_here() -> HttpResponse {
        HttpResponse::NotFound()
            .insert_header((CACHE_CONTROL, "private, no-store"))
            .body("no such page")
    }

    fn routes(site: &mut web::ServiceConfig) {
        site.route("/", web::get().to(|| async { "the shop" }))
            .route("/account", web::get().to(account))
            .route("/admin/users", web::get().to(staff_only))
            .route("/admin/export.csv", web::get().to(staff_only))
            .route("/admin/{tenant}/users", web::get().to(staff_only))
            .route("/orders", web::get().to(orders))
            .route("/orders/{number}", web::get().to(order));
    }

    /// The same routes, with the staff's in a scope of their own that a
    /// wall is around.
    fn routes_with_a_walled_scope(site: &mut web::ServiceConfig) {
        let staff = web::scope("/admin")
            .route("/users", web::get().to(staff_only))
            .route("/export.csv", web::get().to(staff_only))
            .route("/{tenant}/users", web::get().to(staff_only))
            .wrap(Wall::under("/admin", is_staff));
        site.route("/", web::get().to(|| async { "the shop" }))
            .route("/account", web::get().to(account))
            .service(staff);
    }

    /// How a small site is put together.
    #[derive(Clone, Copy)]
    enum Site {
        Open,
        Walled,
        WalledAtOrders,
        WalledWithItsOwnPage,
        WalledAroundAScope,
        TheExample,
    }

    /// Serves a site on a port of its own for as long as the tests run.
    fn served(site: Site) -> SocketAddr {
        let (tell, told) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            actix_web::rt::System::new().block_on(async move {
                // An application is of one kind whatever is around it,
                // so the sites with no wall around all of them have one
                // that keeps nothing. It is made once, and copied into
                // the application of each worker.
                let wall = match site {
                    Site::Open | Site::WalledAroundAScope => Wall::matching(|_| false, is_staff),
                    Site::Walled | Site::WalledAtOrders => Wall::under("/admin", is_staff),
                    Site::WalledWithItsOwnPage => {
                        Wall::under("/admin", is_staff).missing(|_| nothing_here())
                    }
                    Site::TheExample => Wall::under("/admin", example::is_staff),
                };
                // A wall for single orders, which asks the site's rule
                // for whose an order is, or one that keeps nothing.
                let single_orders = match site {
                    Site::WalledAtOrders => Wall::matching(single_order, may_read_order),
                    _ => Wall::matching(|_| false, is_staff),
                };
                let key = Key::generate();
                let server = HttpServer::new(move || {
                    let app = match site {
                        Site::WalledAroundAScope => {
                            App::new().configure(routes_with_a_walled_scope)
                        }
                        Site::WalledWithItsOwnPage => App::new()
                            .configure(routes)
                            .default_service(web::to(nothing_here)),
                        Site::TheExample => App::new().configure(example::routes),
                        _ => App::new().configure(routes),
                    };
                    app.wrap(wall.clone())
                        .wrap(single_orders.clone())
                        .wrap(example::sessions(&key))
                });
                let server = server
                    .workers(2)
                    .disable_signals()
                    .bind(("127.0.0.1", 0))
                    .unwrap();
                tell.send(server.addrs()[0]).unwrap();
                server.run().await.unwrap();
            });
        });
        told.recv().unwrap()
    }

    #[test]
    fn behind_the_wall_whoever_is_kept_out_is_answered_alike() {
        let site = served(Site::Walled);
        keeps_its_part(site, STAFF, CUSTOMER);
        // The router finds a route by a letter that is written as an
        // escape, and the wall is before it.
        assert_eq!(
            asked(site, "/%61dmin/users", None),
            asked(site, "/admin/qzvkp", None)
        );
    }

    #[test]
    #[ignore = asks_the_check!()]
    fn behind_the_wall_the_check_finds_nothing_that_tells() {
        passes_the_check(served(Site::Walled), STAFF, CUSTOMER);
    }

    #[test]
    fn with_the_sites_own_page_a_missing_path_is_answered_alike_in_the_part_and_outside_it() {
        let site = served(Site::WalledWithItsOwnPage);
        keeps_its_part(site, STAFF, CUSTOMER);
        assert_eq!(
            asked(site, "/admin/qzvkp", None),
            asked(site, "/qzvkp", None)
        );
    }

    #[test]
    #[ignore = asks_the_check!()]
    fn with_the_sites_own_page_the_check_finds_nothing_that_shows_a_part_is_kept() {
        let said = passes_the_check(served(Site::WalledWithItsOwnPage), STAFF, CUSTOMER);
        assert!(!said.contains(TOLD_APART), "{said}");
    }

    // A scope is passed the paths that begin as it does, written as it
    // is: the routes of the part and the names beside them. Another
    // spelling of them never comes to it, and is no route either.
    #[test]
    fn around_a_scope_the_wall_keeps_what_comes_to_the_scope() {
        let site = served(Site::WalledAroundAScope);
        let missing = asked(site, "/admin/qzvkp", None);
        assert_eq!(
            (missing.status, &missing.caches),
            (404, &vec!["private, no-store".to_owned()])
        );
        for path in ["/admin/users", "/admin/x/users", "/admin", "/%61dmin/users"] {
            assert_eq!(asked(site, path, None), missing, "{path}");
        }
        assert_eq!(asked(site, "/admin/users", Some(STAFF)).body, "rows");
        assert_eq!(
            asked(site, "/Admin/users", None),
            asked(site, "/qzvkp", None)
        );
    }

    #[test]
    #[ignore = asks_the_check!()]
    fn around_a_scope_the_check_finds_nothing_that_tells() {
        passes_the_check(served(Site::WalledAroundAScope), STAFF, CUSTOMER);
    }

    #[test]
    #[ignore = asks_the_check!()]
    fn with_no_wall_the_check_fails() {
        fails_the_check(served(Site::Open));
    }

    #[test]
    fn behind_a_wall_for_single_orders_only_its_owner_and_the_staff_are_answered_at_one() {
        keeps_single_orders(served(Site::WalledAtOrders));
    }

    #[test]
    #[ignore = asks_the_check!()]
    fn behind_a_wall_for_single_orders_the_check_finds_nothing_that_tells_whichever_customer_asks()
    {
        passes_the_check_at_an_order(served(Site::WalledAtOrders));
    }

    #[test]
    #[ignore = asks_the_check!()]
    fn with_no_wall_the_check_fails_at_an_order() {
        fails_the_check_at_an_order(served(Site::Open));
    }

    // The staff and a customer sign in with a name and a password, and
    // the wall's decision reads the session that the sign-in keeps.
    #[test]
    fn the_example_with_a_session_keeps_its_part() {
        let site = served(Site::TheExample);
        let (staff, customer) = (
            signed_in(site, "ada", "correct horse"),
            signed_in(site, "bob", "battery staple"),
        );
        keeps_its_part(site, &staff, &customer);
        // Nobody is one of the staff by saying so.
        let said = asked(site, "/admin/users", Some("role=staff"));
        assert_eq!(said, asked(site, "/admin/qzvkp", None));
    }

    #[test]
    #[ignore = asks_the_check!()]
    fn the_example_with_a_session_passes_the_check() {
        let site = served(Site::TheExample);
        let (staff, customer) = (
            signed_in(site, "ada", "correct horse"),
            signed_in(site, "bob", "battery staple"),
        );
        passes_the_check(site, &staff, &customer);
    }
}
