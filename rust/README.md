# site-paths for Rust

Stop your site from telling strangers which private routes exist.

If `/admin/reports` answers "sign in" and a made-up address answers
"not found", anybody can tell that your site has a reports page without
seeing a single report. Asking for a list of names gives the list of
what you have. Scanners do that in the first minutes of an attack, and
what they try next is built on it.
[Why hide whether a route exists?](https://github.com/webodik/toller-web/blob/main/docs/why.md)

This is the wall for Rust: in your server, it answers every path of a
private part alike, there or not, for whoever your own code does not
let in. It goes around an axum router, and is a middleware for
actix-web.

It brings nothing that your framework does not already bring.
Apache-2.0.

## Install

```toml
[dependencies]
site-paths = { version = "0.1", features = ["axum"] }   # or "actix"
```

Rust 1.90 or later, with axum 0.8.9 or actix-web 4.20, or later ones.

## Quick start

**1. Ask your deployment what it gives away.** The check is one command
for a site written in anything, and needs Node.js where it runs, which
is not on your server. Name the private part and one route in it that
exists, at the address your visitors use:

```sh
npx -p site-paths site-paths-check --url https://staging.shop.example --under /admin --has /admin/reports
```

It asks as a stranger for that route and for made-up names beside it.
If anything tells them apart, it says what and ends with 1.
[What the check asks and what it takes](https://github.com/webodik/toller-web/tree/main/js#the-check).

**2. If it fails, put a wall around your router.** On axum:

```rust,no_run
use axum::extract::Request;
use axum::http::request::Parts;
use axum::middleware::{from_fn, Next};
use axum::response::Response;
use axum::{routing::get, Router};
use site_paths::axum::Wall;

/// What your sign-in leaves on a request, once it has checked who the
/// caller is.
#[derive(Clone)]
struct Role(&'static str);

/// Your sign-in: a layer of your own, or of the crate that keeps your
/// sessions.
async fn sign_in(request: Request, next: Next) -> Response {
    // ... find the caller's session, and leave their `Role` in
    // `request.extensions_mut()` ...
    next.run(request).await
}

async fn is_staff(request: Parts) -> bool {
    request.extensions.get::<Role>().is_some_and(|role| role.0 == "staff")
}

#[tokio::main]
async fn main() {
    let routes = Router::new()
        .route("/", get(|| async { "the shop" }))
        .route("/admin/reports", get(|| async { "rows" }));
    let walled = Wall::under("/admin", is_staff).around(routes);
    // The sign-in goes around the wall. A router that has the walled
    // site and nothing else takes it as a layer, and is served as any.
    let app = Router::new().fallback_service(walled).layer(from_fn(sign_in));

    let listener = tokio::net::TcpListener::bind("0.0.0.0:8080").await.unwrap();
    axum::serve(listener, app).await.unwrap();
}
```

On actix-web:

```rust,no_run
use actix_web::{web, App, HttpMessage, HttpRequest, HttpServer};
use site_paths::actix::Wall;

/// What your sign-in leaves on a request, once it has checked who the
/// caller is.
struct Role(&'static str);

async fn is_staff(request: HttpRequest) -> bool {
    request.extensions().get::<Role>().is_some_and(|role| role.0 == "staff")
}

#[actix_web::main]
async fn main() -> std::io::Result<()> {
    let wall = Wall::under("/admin", is_staff);
    HttpServer::new(move || {
        App::new()
            .route("/", web::get().to(|| async { "the shop" }))
            .route("/admin/reports", web::get().to(|| async { "rows" }))
            .wrap(wall.clone())
        // .wrap(your sign-in): wrapped later, it runs before the wall
    })
    .bind(("0.0.0.0", 8080))?
    .run()
    .await
}
```

`is_staff` is your own decision about who is let in. It reads what your
sign-in found out, and never what a caller says of themselves: a header
or a cookie that anybody can send is no sign-in. Whoever is not let in
gets the same bare `404` for every path under `/admin`, so a route that
is there and one that is not look the same, and the request never
reaches your routes. Staff go on to your routes as before.

Both are worked out in full, with a sign-in that keeps a session, in
[`examples`](https://github.com/webodik/toller-web/tree/main/rust/examples):
on axum with `tower-sessions`, on actix-web with `actix-session`.

```sh
cargo run --example axum --features axum
```

**3. Run the check again, as your staff as well, and keep it where
your tests run.** It fails when a later change lets an answer tell
again. Asked as a stranger alone it passes where a mistake in your
decision keeps everybody out, your staff among them, so give it what
one of the staff sends:

```sh
WALL_STAFF="cookie: session=..." npx -p site-paths@0.1.10 site-paths-check --url https://staging.shop.example --under /admin --has /admin/reports
```

The version is named so that what is given a session of your staff's
is a version you chose, and not whichever is the newest that day. Make
that session for the check alone, on a preview and not on the site
your customers use, and let it run out soon. What the check writes
names the routes you asked it for and says what tells them, so run it
where the log is yours alone to read.

## What a wall keeps

Requests that reach your server, in every spelling of a path in its
part: `/Admin//reports`, `/%61dmin/reports` and `/admin;v=1/reports`
are all `/admin/reports`, and a path that enters the part and leaves it
again by dots, such as `/admin/../about`, is kept as well. actix-web
finds the route at `/admin/reports` when it is asked for
`/%61dmin/reports`.

What nginx or a CDN answers from a folder of files never comes to your
server, and a wall never sees it.

## axum

**Around the whole router.** `Wall::around` takes your router and gives
a service that passes every request to the wall first.

- **Your router goes in whole, with its state:** after its routes, what
  it nests, its fallback and `with_state`. What comes out is a service
  and no router, so no route can be added to it past the wall.
- **What says who is signed in goes around the wall,** so that it runs
  first. `allow` is given the head of the request, with what those
  layers left in its extensions, and may await: a session that is read
  from a store, or a look in a database.
- **A router that has the walled site and nothing else** is the short
  way to put layers around it and to serve it: `Router::new()
  .fallback_service(walled)`, as in the quick start. Give that router
  no routes of its own: they would be outside the wall. With tower, the
  wall is a layer like any other: `ServiceBuilder::new().layer(sessions)
  .layer(wall).service(routes)`.
- **What writes a path anew goes around the wall as well,** such as
  tower-http's `NormalizePathLayer`: the wall then reads the path your
  router will read.
- **The wall does not go on a router with `layer` or `route_layer`,**
  and not in what a router nests. A router answers some requests itself
  once it has looked the route up: it adds an `allow` header that says
  which methods a route takes, and answers `HEAD` its own way, where a
  route is there and not where none is. A layer on a router comes after
  that lookup, and its answer for a route would be told from its answer
  for a name beside it. A wall that finds itself there answers nothing
  and says why, at the first request.

Where an extractor of yours already says who is let in, the decision
may ask it:

```rust
use axum::extract::FromRequestParts;
use axum::http::{request::Parts, StatusCode};
use site_paths::axum::Wall;

/// What your sign-in leaves on a request, once it has checked who the
/// caller is.
#[derive(Clone)]
struct Role(&'static str);

/// Your own extractor, as your handlers take it.
struct Staff;

impl<S: Sync> FromRequestParts<S> for Staff {
    type Rejection = StatusCode;

    async fn from_request_parts(request: &mut Parts, _state: &S) -> Result<Self, Self::Rejection> {
        match request.extensions.get::<Role>() {
            Some(Role("staff")) => Ok(Staff),
            Some(_) => Err(StatusCode::FORBIDDEN),
            None => Err(StatusCode::UNAUTHORIZED),
        }
    }
}

let wall = Wall::under("/admin", |mut request: Parts| async move {
    Staff::from_request_parts(&mut request, &()).await.is_ok()
});
```

## actix-web

**Around the `App`,** with `wrap`, before whatever says who is signed
in is wrapped: what is wrapped later runs earlier.

- **A wall is made once** and copied into the application of each
  worker, as in the quick start. Its decision is a function, or a
  closure that may be passed between workers.
- **`allow` is given the request,** with what the middleware before the
  wall left in its extensions, and may await.
- **Do not keep that request beyond the decision.** actix-web looks a
  route up for a request that nothing else holds. Where a decision has
  passed the request on to a task it started, or kept it somewhere, the
  lookup panics inside actix-web with ``called `Option::unwrap()` on a
  `None` value``. Take out of the request what is to outlive the
  decision.
- **A part is named from the top of the site, around a scope as well.**
  A route in a scope is named from where the scope is; a part is not.
  Around `web::scope("/admin")` the wall is `Wall::under("/admin",
  ...)`, and around that scope inside `web::scope("/v1")` it is
  `Wall::under("/v1/admin", ...)`. A wall whose part nothing that comes
  to its scope is in says so at the first request, and answers nothing.
- **Around a scope** a wall keeps what comes to the scope: the routes
  of the part and the names beside them, answered alike. Another
  spelling of them, such as `/Admin/reports`, never comes to the scope:
  it is no route, and is answered by the application without the wall.
- **Not around a single resource:** there it would answer for that
  route and for no name beside it. Nothing shows a wall that it is
  there, so it cannot say.

## What it hides, and what it does not

A wall hides which routes its part has. It does not hide that a part is
kept: what a caller who is kept out gets says `cache-control: private,
no-store`, so that a cache between does not give it to whoever asks
next, the staff among them, and your site's own `404` may say
otherwise. The check notes that with a warning and does not fail for
it.

If that matters to you, give the wall the page your site answers a
missing path with, as `missing`, and have that page say the same of
caches. On axum that is one handler for both:

```rust
use axum::http::{header::CACHE_CONTROL, request::Parts, StatusCode};
use axum::response::{Html, IntoResponse, Response};
use axum::{routing::get, Router};
use site_paths::axum::Wall;

/// What your sign-in leaves on a request, once it has checked who the
/// caller is.
#[derive(Clone)]
struct Role(&'static str);

async fn is_staff(request: Parts) -> bool {
    request.extensions.get::<Role>().is_some_and(|role| role.0 == "staff")
}

async fn nothing_here() -> Response {
    let said = [(CACHE_CONTROL, "private, no-store")];
    (StatusCode::NOT_FOUND, said, Html("<h1>Nothing here</h1>")).into_response()
}

let routes = Router::new()
    .route("/admin/reports", get(|| async { "rows" }))
    .fallback(nothing_here);
let walled = Wall::under("/admin", is_staff)
    .missing(|_request| nothing_here())
    .around(routes);
```

The wall finishes that page as the router does: it says how long the
page is, and sends none of it where `HEAD` is asked. On actix-web, give
`missing` what your `default_service` answers.

Your answers to the staff are yours to keep from caches, with
`cache-control: private` or `no-store`. A cache in front of the site
that keeps one gives it to whoever asks next, and never asks the wall.

## A record that belongs to somebody

A wall can stand before single records as it stands before a part: an
order, an invoice, a file. It runs your application's own rule for who
may read the record, before the record's route. A caller the rule
turns away gets what your site answers for a record it does not have,
so an order that is another's and a number no order has look the same.

```rust,no_run
use axum::extract::Path;
use axum::http::request::Parts;
use axum::{routing::get, Router};
use site_paths::axum::Wall;

/// Single orders, and not the list at /orders.
fn single_order(place: &str) -> bool {
    let below = place.strip_prefix("/orders/");
    below.is_some_and(|rest| !rest.is_empty() && !rest.contains('/'))
}

/// Your application's rule for who may read an order.
async fn may_read_order(request: &Parts, number: u64) -> bool {
    // ... ask your store for the order and its owner in one question ...
    let _ = (request, number);
    false
}

async fn may_read(request: Parts) -> bool {
    match request.uri.path().strip_prefix("/orders/").map(str::parse::<u64>) {
        Some(Ok(number)) => may_read_order(&request, number).await,
        _ => false,
    }
}

#[tokio::main]
async fn main() {
    let routes = Router::new()
        .route("/orders", get(|| async { "your orders" }))
        .route("/orders/{number}", get(|Path(number): Path<u64>| async move { format!("order {number}") }));
    let orders = Wall::matching(single_order, may_read);
    let site = Router::new().fallback_service(orders.around(routes));
    let listener = tokio::net::TcpListener::bind("0.0.0.0:8080").await.unwrap();
    axum::serve(listener, site).await.unwrap();
}
```

`may_read_order` is the rule your application has for an order, asked
here in one place before every route of one. The wall decides nothing
of its own: a rule that is wrong is wrong here too. On actix-web the
rule is given the `HttpRequest` and reads `request.path()`.

- **The test is for single records.** `Wall::under("/orders", ...)`
  with this rule would keep everybody from the list at `/orders` as
  well.
- **The rule is asked of every spelling, and of what lies below a
  record.** `/Orders/17`, `/orders//17` and `/orders/17/items` all
  come to it. Have it say yes only to a path it reads as your route
  will, and read the number as the route does, as `parse::<u64>` does
  above where the route takes `Path<u64>`: whatever else comes to it
  is then kept from everybody, the order's owner too. A site with routes below a record, such as
  `/orders/17/items`, has the rule read those as well.
- **Have the rule say no where there is no record, and where nobody
  is signed in.** A rule that compares the owner of an order that is
  not there with a caller who is not signed in compares nothing with
  nothing, and says yes. The check finds it where the two answers
  differ: a stranger is then answered by your route at a number no
  order has, and by the wall at an order.
- **It asks your store at every request for a record,** let in or not.
  Ask whether this caller has a record of that number, in one question
  over an index of both, and not whose the record is: then an order
  that is another's and a number no order has go the same way through
  the store. Asked whose it is, PostgreSQL answered another's order
  three millionths of a second later, which showed in forty thousand
  answers of each; asked the first way, nothing showed
  ([measured](https://github.com/webodik/toller-web/blob/main/docs/public-routes.md#a-record-that-belongs-to-somebody)).
  The check sees a fifth of a millisecond.
- **A rule that fails is a no, unless you say otherwise.** A rule may
  answer a `Result`: an error says that it could not be made, and
  keeps the caller out, the record's owner among them. So while your
  store is down, an owner is answered as for a record that is not
  there. `.undecided(page)` is your answer for that in its place, a
  page that says to try again:

  ```rust,no_run
  use axum::http::request::Parts;
  use axum::http::StatusCode;
  use axum::{routing::get, Router};
  use site_paths::axum::Wall;

  fn single_order(place: &str) -> bool {
      let below = place.strip_prefix("/orders/");
      below.is_some_and(|rest| !rest.is_empty() && !rest.contains('/'))
  }

  /// Your application's rule, which gives an error where its store
  /// did not answer.
  async fn may_read(request: Parts) -> Result<bool, std::io::Error> {
      // ... ask your store whether this caller has an order of that number ...
      let _ = request;
      Ok(false)
  }

  fn main() {
      let routes = Router::new().route("/orders/{number}", get(|| async { "an order" }));
      let orders = Wall::matching(single_order, may_read)
          .undecided(|_request| async { (StatusCode::SERVICE_UNAVAILABLE, "Try again in a moment") });
      let _site: Router = Router::new().fallback_service(orders.around(routes));
  }
  ```

  It tells nothing of which records there are only where the rule
  fails alike for a record that is there and one that is not, as a
  rule does that asks the store one thing by the caller and the
  number. A rule that fails for some records and not for others says
  by that answer which they are. And where such a wall stands inside
  a part that another wall keeps, have the part's wall asked first, so
  that a stranger is kept out of the part before this rule is asked.
- **Whoever is signed out is answered as for a record that is not
  there,** and is not sent to sign in: an answer that says "sign in"
  at an order's address says that the order is there.
- **A number in a request's body is not in its path.** The wall reads
  paths. Run the same rule where the body is read.
- **A list is your code's.** What `/orders` shows to whom is not the
  wall's to decide.

The check holds a record against a number that no record has, which
you name, and is told what the record says:
[the check, for a record](https://github.com/webodik/toller-web/tree/main/js#the-check).

**What else a route for everybody gives away** is asked by the same
check, of a site in any language: a form that says who has an account,
the staff's password being taken where everybody signs in, and text
that is answered with a fault. What mends each, a field the form does
not declare, and what a public route's connection may read, are in
[What a route for everybody gives away](https://github.com/webodik/toller-web/blob/main/docs/public-routes.md).

## Options

| | |
| --- | --- |
| `Wall::under(start, allow)` | A wall around what is under `start`, as a visitor asks for it: the path itself and everything below it, however a request spells it. `/` is the whole site |
| `Wall::matching(fits, allow)` | In place of a start: a wall around the paths that fit your own test, a `Fn(&str) -> bool`, such as `\|place\| place.ends_with(".js.map")`. It is tried on every place a path stands at, in its plain form, which is in small letters: a test that names a capital letter fits nothing, and its wall keeps nothing. With the `regex` crate, whose patterns take time in proportion to the path: `move \|place\| pattern.is_match(place)` |
| `allow` | Your decision, an `async fn` that is given the head of the request (`Parts` on axum, `HttpRequest` on actix-web) and answers `true` for a caller who is let in, or a `Result` of that where it may fail: an error says that the decision could not be made, and is yours to write down where it is made. It is not cut short, so give what it asks a time limit of its own. Where it panics, the request ends as any request whose handler panics, and nobody is let in |
| `.undecided(page)` | For a wall with a test (`Wall::matching`): what answers where your decision could not be had, since `allow` gave an error, as a page that says to try again (`503`). It is given the head of the request and returns a response, as `.missing` does. Without it such a caller is kept out as any other. On a wall under a start it panics when the wall is made: there it would say that the part is kept. Whatever it answers, the answer says that no cache may keep it |
| `.missing(page)` | What answers a caller who is kept out, in place of the bare `404`: an `async fn` that is given the head of the request and returns a response. It is not your router: nothing that is kept out is passed on to it. Whatever it answers, the answer says that no cache may keep it |

A wall cannot be made with no part or with no decision, and one whose
start names nothing is refused when it is made: a wall that keeps
nothing, or everything by a setting that was not made, is not one to
find out about later.

A decision that waits holds none of your site's places: where the site
takes so many requests at once and no more, a request outside the part
does not wait for it.

## How a path is read

A wall keeps a path that stands in its part at any point as it is read,
segment by segment, and not only where it ends: `/admin/../users` is
kept by a wall under `/admin`, since a server that does not resolve
dots finds a route by it. Escapes are decoded, a backslash or a doubled
slash is one slash, what follows a semicolon in a segment is left out,
and the letters A to Z are made small. A path of more than 64 segments
is kept by every wall. `site_paths::plain` gives a path as it is read.

The reading is held to two lists that the walls for every language
share, in [`vectors`](https://github.com/webodik/toller-web/tree/main/vectors):
how a path reads however it is spelled, and which paths a wall keeps.

A wall keeps what is asked for, and not what the site publishes of
itself. If yours serves a description of its API, leave the part's
routes out of it: the check reads `/openapi.json`, `/swagger.json` and
`/v3/api-docs` for them.

## What it costs

A wall reads the path of every request, and for a request outside its
part that is all it does. Measured with Rust 1.97 on an Apple M4 Max,
in millionths of a second, with a site behind that does nothing, so
that the time is the wall's own:

| A request | axum | actix-web |
| --- | --- | --- |
| outside the part | 0.17 µs | 0.20 µs |
| in the part, from a caller who is let in | 0.28 µs | 0.25 µs |
| in the part, from a caller who is kept out | 0.32 µs | 0.26 µs |
| with a path of 8 KB of escapes | 4.4 µs | |
| with a path of 64 long segments | 5.7 µs | |

The last two are the addresses that cost a wall the most. It reads no
path further than 64 segments, so a longer one costs no more.

To measure it on your machine, in a copy of this repository:

```sh
cargo run --release --manifest-path bench/Cargo.toml
```

Every change is measured against the last release, both on the same
machine in the same run, and a version that is slower is not released
([`bench/compare.js`](https://github.com/webodik/toller-web/blob/main/bench/compare.js)).

## What it was tried on

axum 0.8.9 and actix-web 4.20, on Rust 1.90 and on the current one,
each behind a real server and asked by the check as a stranger, a
customer and the staff: without the wall the check fails, with it the
check passes. So do the two examples, whose callers sign in to a
session of `tower-sessions` 0.15 and of `actix-session` 0.12. No cache
or CDN was put in front.

## The other walls, and being told

The walls for JavaScript, Python and Ruby, and the check, are
[beside this one](https://github.com/webodik/toller-web); the walls for
[Go](https://github.com/webodik/site-paths-go) and
[PHP](https://github.com/webodik/site-paths-php) are repositories of
their own. Being told who came asking is the JavaScript package's
hand-off, and is not here.

## Tests

```sh
cargo test --all-features
```

Each framework runs behind a real server. That much needs nothing but
Rust. The tests that have the check ask each site are left out unless
they are asked for, and need Node.js:

```sh
SITE_PATHS_CHECK="npx --yes --package site-paths@0.1.10 site-paths-check" cargo test --all-features -- --include-ignored
```

## Changes

**0.1.3.** A decision may answer a `Result`, and a wall with a test
may be given an answer for a decision that could not be had
(`.undecided`): where `allow` gives an error, it is given in place of
the answer that nothing is there, so that the owner of a record is not
told that it is gone while the store is down. It is kept by no cache.
A decision that answers `bool` does as it did. The README says how a
rule for a record asks its store, and where to read what else a route
for everybody gives away.

**0.1.2.** The documents say more, and nothing in the wall is changed.
The README says how a wall stands before single records, such as an
order by its number, with your application's own rule for who may read
one. And it says that the test given to `Wall::matching` sees a path in
small letters: one that names a capital letter fits nothing, and its
wall keeps nothing.

**0.1.1.** A wall takes a little less of a request: a path that is
written as it reads is read where it is, with no copy made of it.
Nothing that a wall keeps or answers has changed.

## License

Apache-2.0: see `LICENSE`.
