# site-paths for Rust

Stop your site from telling attackers which private routes and records
exist.

`site-paths` is Toller's open-source toolkit for the first step of an
attack: finding out what a site has. This crate is its wall for axum
and actix-web, behind the features `axum` and `actix`. It brings
nothing that your framework does not already bring. Apache-2.0.

## Why

**Attacks are now run by AI-driven frameworks.** In November 2026
Google's Threat Intelligence Group
[reported](https://cloud.google.com/blog/topics/threat-intelligence/agentic-threat-activity-crosses-a-significant-threshold)
threat actors using such frameworks "to fully automate vulnerability
discovery and exploitation without a human in the loop for the first
time". One campaign ran "systematic reconnaissance and vulnerability
scanning against a wide range of organizations in Asia".

**Every attack starts with reconnaissance, and most sites answer it for
free.** If `/admin/reports` answers "sign in" and a made-up path answers
"not found", anyone can tell that the reports page exists without
seeing a single report. Ask for a list of likely names and you get back
the list of what is there.

**The fix is to answer both the same way.** Then the scan learns nothing
it can build on.
[More on why](https://github.com/webodik/toller-web/blob/main/docs/why.md).

## What our lab measured

We run AI-driven attack frameworks against test sites in a closed lab
and count what they get.

| What the frameworks tried | Unprotected | Protected |
| --- | --- | --- |
| **Find which of 8 private staff routes exist.** 7 runs each way, 2 frameworks, 2 models | Right about all 8, in every run | Behind the wall: not one route could be told from a made-up name, in any run. The frameworks had the wall's source code |
| **Read other customers' orders by changing the number in the URL** | 142 and 102 records read, in the 2 runs counted | Behind a wall for single records: 0 records, in 20 runs of 20 |

These numbers are from one test application with flaws we put there, a
handful of runs, and two frameworks. The application ran the JavaScript
wall. The walls for the other languages read paths by the same test
cases and pass the same check from outside. The numbers show what the
wall closes. They are not a share of attacks stopped.
[How we tested](https://github.com/webodik/toller-web/blob/main/docs/why.md#what-our-lab-measured).

## What you get

| | What it does | What it needs |
| --- | --- | --- |
| [The wall](#the-wall) | Middleware that runs before your router. Callers you don't let in get the same "not found" for every path of a private part, whether the route exists or not | axum or actix-web |
| [The check](#the-check) | One command that asks a deployment from outside and fails if any answer gives a private route away. It [ships in the JavaScript package](https://github.com/webodik/toller-web/blob/main/docs/check.md) and works on a site in any language | The deployment's address, and Node.js where the check runs |
| Alerts | Tell you who came probing | The JavaScript package's [hand-off](https://github.com/webodik/toller-web/blob/main/docs/hand-off.md). This crate has none |

The wall also exists for
[JavaScript, Python, Ruby, Go and PHP](https://github.com/webodik/toller-web).

## Install

```toml
[dependencies]
site-paths = { version = "0.1", features = ["axum"] }   # or "actix"
```

Rust 1.90 or later, with axum 0.8.9 or actix-web 4.20, or later ones.

## Quick start

**1. Ask your deployment what it gives away.** The check needs Node.js
where it runs, which is not on your server. Name the private part and
one route in it that exists. Use the address your visitors use.

```sh
npx -p site-paths site-paths-check --url https://staging.shop.example --under /admin --has /admin/reports
```

It asks as a stranger for that route and for made-up names beside it.
If anything tells them apart, it says what and exits with 1.

**2. If it fails, put a wall around your router.** On axum
([actix-web is below](#actix-web)):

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

`is_staff` is your decision about who is let in. It must read what your
sign-in established, never what callers say about themselves: a header
or cookie that anyone can send is not a sign-in. Everyone else now gets
the same bare `404` for every path under `/admin`, and the request
never reaches your routes. Staff reach your routes as before.

**3. Run the check again, as your staff too, and keep it in CI.** It
fails if a later change starts leaking again. As a stranger alone, it
also passes when a mistake in your decision keeps everyone out, staff
included. So give it what a staff member sends:

```sh
WALL_STAFF="cookie: session=..." npx -p site-paths@0.1.12 site-paths-check --url https://staging.shop.example --under /admin --has /admin/reports
```

The version is pinned so that you hand a staff session to a version
you chose, not to whichever is newest that day. Make that session for
the check alone, on a preview deployment, and let it expire soon. The
output names the routes you asked about, so don't run it where logs are
public.

## The wall

The wall runs before your site looks a route up. That order is the
point: an answer made to look the same *after* routing can still be
told apart.

Both frameworks have a full example with a sign-in that keeps a
session, in
[`examples`](https://github.com/webodik/toller-web/tree/main/rust/examples):
axum with `tower-sessions`, actix-web with `actix-session`. Run one
with `cargo run --example axum --features axum`.

### axum

`Wall::around(router)` returns a service that asks the wall first.

- **Pass the finished router, with its state:** after its routes,
  nested routers, fallback and `with_state`. The result is a service,
  not a router, so no route can be added past the wall.
- **Layers go around the wall:** your sign-in, so that it runs first,
  and anything that rewrites the path, such as tower-http's
  `NormalizePathLayer`, so that the wall reads the path your router
  will. Add them to a router that holds only the walled site, as in the
  quick start, and give it no routes of its own: they would be outside
  the wall. With tower, the wall is a layer like any other:
  `ServiceBuilder::new().layer(sessions).layer(wall).service(routes)`.
- **`allow` gets the head of the request (`Parts`),** with what those
  layers left in its extensions, and may await a session store or a
  database.
- **Don't add the wall with `layer` or `route_layer`,** or inside a
  nested router. After its lookup, a router answers some requests
  itself, only where a route exists: it adds an `allow` header with
  the route's methods, and answers `HEAD` its own way. A wall behind
  that lookup could be told apart, so it panics at the first request
  and says why.

If an extractor of yours already says who is let in, the decision can
ask it:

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

### actix-web

Wrap the `App` with the wall *before* you wrap your sign-in: what is
wrapped later runs earlier.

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

- **Make the wall once** and clone it into each worker's `App`. Its
  decision is a function, or a closure that is `Send + Sync`.
- **`allow` gets the `HttpRequest`,** with what the middleware before
  the wall left in its extensions, and may await.
- **Don't keep that request beyond the decision.** actix-web looks a
  route up only for a request that nothing else holds. If the decision
  moved the request into a task it spawned, or stored it, the lookup
  panics inside actix-web with ``called `Option::unwrap()` on a `None`
  value``. Copy out of the request what must outlive the decision.
- **Around a scope, name the part from the top of the site:**
  `Wall::under("/admin", ...)` around `web::scope("/admin")`, and
  `Wall::under("/v1/admin", ...)` where that scope is inside
  `web::scope("/v1")`. If nothing that reaches the scope can be in the
  wall's part, the wall panics at the first request and says why. The
  wall keeps what reaches the scope: the part's routes and made-up
  names beside them. Another spelling, such as `/Admin/reports`, is no
  route and never reaches it: the application answers it without the
  wall.
- **Not around a single resource.** There the wall would answer for
  that route and for no name beside it. It can't detect this, so it
  can't warn you.

### Your own 404 page

A wall hides which routes exist, not that a part is private. Its
answers say `cache-control: private, no-store`, and your site's own
`404` may say something else. The check warns about this without
failing. To close it, pass the page your site answers a missing path
with as `missing`, and have that page set the same header. On axum that
is one handler for both:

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

The wall finishes that page as the router does: it sets
`content-length`, and sends no body for `HEAD`. On actix-web, give
`missing` what your `default_service` answers.

### Options

| Option | |
| --- | --- |
| `Wall::under(start, allow)` | A wall for `start` and everything below it, however a request spells it. `/` is the whole site |
| `Wall::matching(fits, allow)` | Instead of a start: a wall for the paths that pass your own test, a `Fn(&str) -> bool`, such as `\|place\| place.ends_with(".js.map")`. The test sees normalized paths, which are in lower case: a test that names a capital letter matches nothing, and its wall keeps nothing. It is tried at every segment as a path is read, so a test for `/orders/17` also keeps `/orders/17/items`. With the `regex` crate, whose patterns take time in proportion to the path: `move \|place\| pattern.is_match(place)` |
| `allow` | Your decision: an `async fn` that gets the head of the request (`Parts` on axum, `HttpRequest` on actix-web) and returns `true` to let the caller in. It may return `Result<bool, E>` instead: `Err` means the decision could not be made, and keeps the caller out. The wall drops the error, so log it where it happens. Not time-limited: give what it awaits a timeout of its own. On axum, a decision that waits takes none of your site's capacity: if the site limits how many requests it takes at once, a request outside the part doesn't wait for it. If it panics, the request ends like any request whose handler panics, and nobody is let in |
| `.missing(page)` | What a kept-out caller gets instead of the bare `404`: an `async fn` that gets what `allow` gets and returns a response. It is not your router: a kept-out request is never passed on to it |
| `.undecided(page)` | Only with `Wall::matching`: what to answer when `allow` returned `Err`, such as a "try again" page with `503`. An `async fn` like `.missing`. Without it such callers are kept out like anyone else. On `Wall::under` it panics when the wall is built: there it would reveal that the part is private. See [single records](#protect-single-records) |
| `.around(router)` | axum only: puts the wall around your router and returns the service to serve. On actix-web, pass the wall to `App::wrap` |

A wall can't be built without a part and a decision, and `Wall::under`
panics on an empty or blank start. A wall that keeps nothing, or
everything because of an unset variable, should fail loudly at startup.

### Good to know

- **Paths are normalized as the most forgiving server would read
  them:** escapes decoded, a backslash or a doubled slash as one slash,
  what follows a semicolon in a segment dropped, A to Z in lower case.
  So `/Admin//reports`, `/%61dmin/reports` and `/admin;v=1/reports` are
  all `/admin/reports`. actix-web itself finds the route at
  `/admin/reports` when asked for `/%61dmin/reports`.
  `site_paths::plain` returns a path as the wall reads it. The walls
  for every language are held to the same
  [`vectors`](https://github.com/webodik/toller-web/tree/main/vectors).
- **Paths that leave the part with dots are kept too,** such as
  `/admin/../about`: a server that doesn't resolve dots routes on the
  path as written. So is any path deeper than 64 segments.
- **Kept-out answers are never cached.** The wall sets
  `cache-control: private, no-store` on them, whether the answer is the
  bare `404`, `missing` or `undecided`. Mark your staff's answers
  `private` or `no-store` too: a cache in front would serve them to the
  next caller without asking the wall.
- **A wall can't hide what your site publishes about itself.** Leave
  the part's routes out of an API description you serve. The check
  reads `/openapi.json`, `/swagger.json` and `/v3/api-docs` for them.
- **Static files are not covered.** What nginx or a CDN answers from a
  folder of files never reaches your server, and a wall never sees it.
- **It is not authorization.** It hides the list of routes from
  strangers. What a signed-in user may do is still your code's job.

## Protect single records

`/orders/17` should answer its owner. If it answers anyone signed in,
every order can be read by counting. If it answers "forbidden" for
someone else's order and "not found" for a free number, nobody reads an
order but everybody learns which numbers exist.

Put a wall before single records: an order, an invoice, a file. It runs
your own ownership rule before the record's route, and answers everyone
else exactly as for a record that doesn't exist.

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

`may_read_order` is your application's rule. The wall decides nothing
itself: a wrong rule is wrong here too. On actix-web the rule gets the
`HttpRequest` and reads `request.path()`.

- **Use a test for single records.** `Wall::under("/orders", ...)` with
  this rule would also keep everyone out of the list at `/orders`.
- **The rule sees every spelling and everything below a record:**
  `/Orders/17`, `/orders//17`, `/orders/17/items`. Have it say yes only
  to a path it parses the way your route does, as `parse::<u64>` does
  above where the route takes `Path<u64>`. Anything else is then kept
  from everybody, the owner included, so if your site has routes below
  a record, have the rule parse those too.
- **Say no when there is no record and when nobody is signed in.** A
  rule that compares a missing order's owner with a missing user
  compares `None` with `None` and says yes. A stranger then gets your
  route's answer at a free number and the wall's at an order. The
  check finds it where those two differ.
- **Ask your database one question: does this caller have a record
  with this number?**
  `SELECT EXISTS (SELECT 1 FROM orders WHERE customer_id = $1 AND id = $2)`,
  over an index on both columns. The rule runs on every request for a
  record, let in or not. Asking *whose* the record is takes a different
  path for someone else's record than for a free number. We measured
  that difference at 3 millionths of a second in PostgreSQL, over
  40,000 answers of each; asked the first way, nothing showed
  ([measurement](https://github.com/webodik/toller-web/blob/main/docs/public-routes.md#ask-the-database-one-question)).
  The check itself sees a fifth of a millisecond.
- **Decide what happens when the rule fails.** A rule may return a
  `Result`. By default `Err` keeps the caller out, so while your
  database is down an owner is told their own record doesn't exist.
  Give `.undecided(...)` to answer "try again" instead:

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

  This is safe only if the rule fails the same way for a record that
  exists and one that doesn't, as the one-question rule above does. A
  rule that fails for some records and not others reveals which. If
  the wall sits inside a part that another wall keeps, have the part's
  wall asked first, so a stranger is kept out before this rule runs.
- **A slow rule is not cut short.** This wall waits as long as the rule
  takes, and a rule fails only by returning `Err`. Give what the rule
  awaits a timeout of its own.
- **Signed-out callers get "not found", not "sign in".** A sign-in
  redirect at an order's address says the order exists.
- **A number in a request body is not in the path.** The wall reads
  paths. Run the same rule where you read the body.
- **Lists are your code's job.** What `/orders` shows to whom is not
  the wall's decision.

## The check

```sh
WALL_STAFF="cookie: session=..." npx -p site-paths@0.1.12 site-paths-check --url https://staging.shop.example --under /admin --has /admin/reports
```

The check is part of the JavaScript package and works on a site written
in any language. It asks for each route you name and for made-up names
beside it, as a stranger and as each caller you give it, and exits with
1 if anything tells a real route from a made-up one. It can also check:

- **single records:** you name a number that no record has, and tell it
  what the real record says;
- **sign-in and sign-up forms,** for answers that reveal who has an
  account, and for a staff password that the public form accepts;
- **routes that take typed input,** for error pages that leak.

[The check: every option, what fails, and what it cannot see](https://github.com/webodik/toller-web/blob/main/docs/check.md).

[Public routes](https://github.com/webodik/toller-web/blob/main/docs/public-routes.md)
says how to fix what it finds there, and covers a field the form does
not declare and what a public route's database connection may read.

## Performance

A wall reads the path of every request. For a request outside its part
that is all it does. Measured with Rust 1.97 on an Apple M4 Max, with a
site behind it that does nothing:

| A request | axum | actix-web |
| --- | --- | --- |
| outside the part | 0.17 µs | 0.20 µs |
| in the part, let in | 0.28 µs | 0.25 µs |
| in the part, kept out | 0.32 µs | 0.26 µs |
| a path of 8 KB of escapes | 4.4 µs | |
| a path of 64 long segments | 5.7 µs | |

The last two are the most expensive inputs. Paths are read no deeper
than 64 segments, so a longer one costs no more.

Measure it yourself with
`cargo run --release --manifest-path bench/Cargo.toml` in the `rust`
folder of a clone of the repository. Every change is benchmarked
against the last release, on the same machine in the same run, and a
slower version is not released
([`bench/compare.js`](https://github.com/webodik/toller-web/blob/main/bench/compare.js)).

## Tested with

- axum 0.8.9 and actix-web 4.20, on Rust 1.90 and the current release,
  each behind a real server. The check asks as a stranger, a customer
  and staff: it fails without the wall and passes with it.
- The two examples, the same way, with sessions of `tower-sessions`
  0.15 and `actix-session` 0.12.
- A wall for single records on both frameworks, with the check asking
  as the record's owner and as another customer.
- Not tested: a cache or CDN in front.

`cargo test --all-features` runs each framework behind a real server
and needs only Rust. The tests that run the check against each site are
skipped unless you ask for them, and need Node.js:

```sh
SITE_PATHS_CHECK="npx --yes --package site-paths@0.1.12 site-paths-check" cargo test --all-features -- --include-ignored
```

## Help us test it

We would be glad of help from security experts and developers. Try to
get past the wall, run the check against a staging deployment, and tell
us what you find, above all where we are wrong:
[issues](https://github.com/webodik/toller-web/issues). If you find a way
past a wall, please
[report it privately](https://github.com/webodik/toller-web/security/advisories/new)
first.

## Changes

See [CHANGELOG.md](https://github.com/webodik/toller-web/blob/main/rust/CHANGELOG.md).

## License

Apache-2.0. See `LICENSE`.
