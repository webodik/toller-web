//! Measures what the package takes of a request, so that a site is not
//! made slower by it and a version is not slower than the one before.
//!
//! ```text
//! cargo run --release --manifest-path bench/Cargo.toml
//! ```
//!
//! It is a package of its own, which measures the one beside it by what
//! that gives a site and by nothing inside it, so that a copy of this
//! folder beside an earlier version measures that one
//! (`../../bench/compare.js`).
//!
//! The site behind a wall does nothing here: the time is the package's
//! own. Each case is run in batches of about ten milliseconds, and the
//! quickest batch is the time: whatever else the machine does makes a
//! batch slower and none quicker. It writes nanoseconds for one
//! request.

use std::convert::Infallible;
use std::future::{ready, Future, Ready};
use std::hint::black_box;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::task::{Context, Poll};
use std::time::{Duration, Instant};

use actix_web::dev::{
    always_ready, Payload, Service as ActixService, ServiceRequest, ServiceResponse, Transform as _,
};
use actix_web::test::TestRequest;
use actix_web::{HttpRequest, HttpResponse};
use axum::http::{Request, StatusCode};
use tokio::runtime::{Builder, Runtime};
use tower_layer::Layer as _;
use tower_service::Service;

const BATCH: Duration = Duration::from_millis(10);
const BATCHES: usize = 20;
const QUERY: &str = "page=2";

/// How often a request came to the site, which says that a case asked
/// what its name says: only whoever is kept out does not come there.
static REACHED: AtomicUsize = AtomicUsize::new(0);

/// Measures a case, and says its time where it asked what its name
/// says.
fn asked_as_named<F: Future>(
    runtime: &Runtime,
    name: &str,
    once: impl FnMut() -> F,
) -> (String, u128) {
    REACHED.store(0, Ordering::Relaxed);
    let took = measured(runtime, once);
    let reached = REACHED.load(Ordering::Relaxed);
    assert!(
        (reached == 0) == name.ends_with("kept out"),
        "{name}: the request came to the site {reached} times"
    );
    (name.to_owned(), took)
}

/// The requests a wall under /admin is asked. Two are written to cost
/// a wall the most that an address can: escapes from end to end, and
/// as many segments as a path is read to, each a long one.
fn asked() -> Vec<(&'static str, String)> {
    vec![
        ("outside the part", "/products/42".to_owned()),
        ("let in", "/admin/reports".to_owned()),
        ("kept out", "/admin/reports".to_owned()),
        (
            "outside, 8 KB of escapes",
            format!("/{}", "%41".repeat(2700)),
        ),
        (
            "outside, 64 long segments",
            "/abcdefghijklmnopqrstuvwxyz012345".repeat(64),
        ),
    ]
}

/// Nanoseconds for one call, by the quickest of the batches.
fn measured<F>(runtime: &Runtime, mut once: impl FnMut() -> F) -> u128
where
    F: Future,
{
    let mut batch = |times: u32| {
        runtime.block_on(async {
            let start = Instant::now();
            for _ in 0..times {
                black_box(once().await);
            }
            start.elapsed()
        })
    };
    let mut times = 1;
    while batch(times) < BATCH {
        times *= 2;
    }
    let quickest = (0..BATCHES).map(|_| batch(times)).min().unwrap_or_default();
    (quickest.as_nanos() + u128::from(times) / 2) / u128::from(times)
}

/// A site that does nothing, for the wall for axum.
#[derive(Clone)]
struct TheSite;

impl Service<Request<()>> for TheSite {
    type Response = StatusCode;
    type Error = Infallible;
    type Future = Ready<Result<StatusCode, Infallible>>;

    fn poll_ready(&mut self, _: &mut Context<'_>) -> Poll<Result<(), Infallible>> {
        Poll::Ready(Ok(()))
    }

    fn call(&mut self, _: Request<()>) -> Self::Future {
        REACHED.fetch_add(1, Ordering::Relaxed);
        ready(Ok(StatusCode::OK))
    }
}

/// The wall for axum, as a layer around what the site is.
fn for_axum(runtime: &Runtime, cases: &mut Vec<(String, u128)>) {
    for (name, path) in asked() {
        let let_in = name == "let in";
        let wall = site_paths::axum::Wall::under("/admin", move |_| async move { let_in });
        let mut walled = wall.layer(TheSite);
        let (head, ()) = Request::builder()
            .uri(format!("{path}?{QUERY}"))
            .header("host", "shop.example")
            .header("cookie", "session=4f1c0f0e2b7a4d6c9a1e5b3d8c7f6a50")
            .body(())
            .expect("a request")
            .into_parts();
        cases.push(asked_as_named(runtime, &format!("axum: {name}"), || {
            walled.call(Request::from_parts(head.clone(), ()))
        }));
    }
}

/// A site that does nothing, for the wall for actix-web.
struct ActixSite;

impl ActixService<ServiceRequest> for ActixSite {
    type Response = ServiceResponse;
    type Error = actix_web::Error;
    type Future = Ready<Result<ServiceResponse, actix_web::Error>>;

    always_ready!();

    fn call(&self, request: ServiceRequest) -> Self::Future {
        REACHED.fetch_add(1, Ordering::Relaxed);
        let (request, _) = request.into_parts();
        ready(Ok(ServiceResponse::new(
            request,
            HttpResponse::Ok().finish(),
        )))
    }
}

/// The wall for actix-web, as the middleware that an `App` wraps.
fn for_actix(runtime: &Runtime, cases: &mut Vec<(String, u128)>) {
    for (name, path) in asked().into_iter().take(3) {
        let let_in = name == "let in";
        let wall =
            site_paths::actix::Wall::under("/admin", move |_: HttpRequest| async move { let_in });
        let walled = runtime
            .block_on(wall.new_transform(ActixSite))
            .expect("a wall around the site");
        let request = TestRequest::get()
            .uri(&format!("{path}?{QUERY}"))
            .insert_header(("host", "shop.example"))
            .insert_header(("cookie", "session=4f1c0f0e2b7a4d6c9a1e5b3d8c7f6a50"))
            .to_http_request();
        cases.push(asked_as_named(
            runtime,
            &format!("actix-web: {name}"),
            || walled.call(ServiceRequest::from_parts(request.clone(), Payload::None)),
        ));
    }
}

fn main() {
    let runtime = Builder::new_current_thread()
        .build()
        .expect("a runtime to await in");
    let mut cases = Vec::new();
    for_axum(&runtime, &mut cases);
    for_actix(&runtime, &mut cases);
    let cases: Vec<String> = cases
        .iter()
        .map(|(name, took)| format!("{name:?}: {took}"))
        .collect();
    println!(
        "{{\"runtime\": \"Rust\", \"cases\": {{{}}}}}",
        cases.join(", ")
    );
}
