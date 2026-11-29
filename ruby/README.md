# site_paths for Ruby

Stop your site from telling attackers which private routes and records
exist.

`site_paths` is the wall from Toller's open-source toolkit for the first
step of an attack: finding out what a site has. It is Rack middleware,
for Rails, Sinatra and anything else on Rack. No dependencies.
Apache-2.0.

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
| [The wall](#the-wall) | Middleware that runs before your router. Callers you don't let in get the same "not found" for every path of a private part, whether the route exists or not | A Rack application: Rails, Sinatra or plain Rack |
| [The check](#the-check) | One command that asks a deployment from outside and fails if any answer gives a private route away. It [ships in the JavaScript package](https://github.com/webodik/toller-web/blob/main/docs/check.md) and works on a site in any language | The deployment's address, and Node.js where the check runs |
| Alerts | Tell you who came probing | The JavaScript package's [hand-off](https://github.com/webodik/toller-web/blob/main/docs/hand-off.md). This gem has none |

The wall also exists for
[JavaScript, Python, Rust, Go and PHP](https://github.com/webodik/toller-web).

## Install

```ruby
# Gemfile
gem "site_paths"
```

Ruby 3.3 or later.

## Quick start

**1. Ask your deployment what it gives away.** The check needs Node.js
where it runs, which is not your server. Name the private part and one
route in it that exists. Use the address your visitors use.

```sh
npx -p site-paths site-paths-check --url https://staging.shop.example --under /admin --has /admin/reports
```

It asks as a stranger for that route and for made-up names beside it.
If anything tells them apart, it says what and exits with 1.

**2. If it fails, add a wall.** Put it after whatever identifies the
signed-in user and before your routes. On Rails:

```ruby
# config/initializers/wall.rb
Rails.application.config.middleware.use SitePaths::Wall,
  under: "/admin",
  allow: ->(env) { env.dig("rack.session", "role") == "staff" }
```

`allow` is your decision about who is let in. Everyone else now gets
the same plain `404` for every path under `/admin`, and the request
never reaches your routes. Staff reach your routes as before.

**3. Run the check again, as staff too, and keep it in CI.** It fails
if a later change starts leaking again. Asked only as a stranger, it
also passes when a mistake in `allow` keeps everybody out, staff
included. So give it what a staff member's browser sends:

```sh
WALL_STAFF="cookie: _shop_session=..." npx -p site-paths@0.1.11 site-paths-check --url https://staging.shop.example --under /admin --has /admin/reports
```

The version is pinned so that you hand a staff session to a version
you chose, not to whichever is newest that day. Make that session for
the check alone, on a preview deployment, not production, and let it
expire soon. The output names the routes you asked about, so don't run
it where logs are public.

## The wall

The wall runs before your site looks a route up. That order is the
point: an answer made to look the same *after* routing can still be
told apart by how long it took.

### Rails

Add the wall in a file under `config/initializers`, as in the quick
start. It then runs last in the middleware stack: after the session
and whatever your gems add, and before the routes are looked up.
`bin/rails middleware` shows the order.

- **`allow` gets the Rack environment.** The session is
  `env["rack.session"]`, read the way your controllers read it. Reading
  it creates no session, so a stranger who is kept out gets no cookie.
  `env.dig("rack.session", "role")` is `nil` when there is no session
  at all, as in an API-only application.
- **Signed in by a library?** The user is where its middleware left
  them. Devise's runs before the wall, so `env["warden"]` is there.
- **Token APIs** mostly authenticate in controllers, which run after a
  route was found. Before that nothing has read the token: have `allow`
  read it from `env["HTTP_AUTHORIZATION"]`, as your controllers do.
- **Rails finds a route by more than one spelling.** `/admin/users/`,
  `/admin/users.json` and `/admin//users` all reach the route at
  `/admin/users`, and `/admin/%2e%2e/users` reaches a route with a
  parameter. The wall keeps each, and `/admin.json` too: to Rails that
  is the route at `/admin`.
- **The staff sign-in page** must be outside the part, or let in by
  `allow` for everybody: nobody can sign in at a page they are kept
  from.
- **To answer with your site's own 404 page,** the one in
  `public/404.html`, pass it as `missing`:

  ```ruby
  nothing_here = ActionDispatch::PublicExceptions.new(Rails.public_path)
  Rails.application.config.middleware.use SitePaths::Wall,
    under: "/admin",
    allow: ->(env) { env.dig("rack.session", "role") == "staff" },
    missing: ->(env) { nothing_here.call(env.merge("PATH_INFO" => "/404")) }
  ```

### Sinatra

```ruby
require "site_paths"

use SitePaths::Wall, under: "/admin", allow: ->(env) { env.dig("rack.session", "role") == "staff" }
```

Sinatra runs what you give to `use` after its own middleware, sessions
included, and before its routes. With sessions on, Sinatra itself sets
a session cookie on every answer, whether the wall keeps the caller out
or not. Sinatra's own 404 page, as a deployment sends it, is this:

```ruby
missing: ->(_env) { [404, { "content-type" => "text/html;charset=utf-8" }, ["<h1>Not Found</h1>"]] }
```

Sinatra's own answer has one more header, `x-cascade`, which passes an
unknown request on to another application. The wall's answer doesn't:
a kept-out request is passed on to nobody.

### Plain Rack

Put the wall around everything that finds routes. Where Rack tries one
application after another (`Rack::Cascade`), put it around all of them:
Rack tries the next application when one answers `404`, which is what
the wall answers.

### Options

| Option | |
| --- | --- |
| `under` | The start of the private part, as a visitor asks for it: that path and everything below it, however a request spells it. `/` is the whole site |
| `match` | Instead of `under`: a `Regexp` (or the source of one, as a string) for the paths to keep, such as `%r{\A/(en\|de)/admin(/\|\z)}` for a part under each language. Matched case-insensitively, because paths are compared in lower case. Time-limited: each match gets 1 second, unless the pattern has a timeout of its own (`Regexp.new(source, timeout: 2)`) or your application sets `Regexp.timeout`. A path it times out on is kept |
| `allow` | Your decision, called with the request's Rack environment. Only `true` itself lets a caller in. Anything else, or any error it raises, keeps the caller out. The error is written to `rack.errors`, where your server logs errors. Not time-limited: give what it asks a timeout of its own |
| `missing` | Optional. A Rack application that answers a kept-out caller in place of the plain `404`: your site's page for a path that doesn't exist. It gets the request's environment as it came. It is not your site: the wall passes nothing it keeps out on to your routes. If it raises or returns no valid Rack response, the plain `404` is sent and the error is written as for `allow` |
| `undecided` | Only with `match`. Optional. A Rack application that answers when `allow` raised, such as a "try again" page with `503`. Without it such callers are kept out like anyone else. With `under` the wall refuses it: there it would say that the part is private. If it raises or returns no valid Rack response, the caller is kept out. See [single records](#protect-single-records) |

A wall raises `ArgumentError` when it is created with no part or two,
with a start or pattern that is empty, or with no `allow`. A wall that
would keep nothing, or everything because of an unset variable, fails
loudly instead.

### Good to know

- **Paths are normalized as the most forgiving server would read them:**
  escapes decoded, a backslash or a doubled slash as one slash, what
  follows a semicolon in a segment dropped, A to Z in lower case. So
  `/Admin//reports`, `/%61dmin/reports` and `/admin;v=1/reports` are
  all `/admin/reports`. `SitePaths.plain(path)` returns a path as the
  wall reads it. The walls for every language are held to the same
  [`vectors`](https://github.com/webodik/toller-web/tree/main/vectors).
- **Mounting doesn't change the part.** An application mounted below
  another keeps its part whether `under` names it from the top of the
  site or from the mount point.
- **Paths that leave the part with dots are kept too,** such as
  `/admin/../users`: a server that doesn't resolve dots routes on the
  path as written. So is any path deeper than 64 segments.
- **Kept-out answers are never cached.** The wall sets
  `cache-control: private, no-store` on them, whether the answer is the
  plain `404`, `missing` or `undecided`. Mark your staff's answers
  `private` or `no-store` too: a cache in front would serve them to the
  next caller without asking the wall.
- **A wall hides which routes exist, not that a part is private.** If
  your site's own 404 has other cache headers, a caller can tell it
  from the wall's answer. The check warns about this without failing.
  To close it, give your 404 page `cache-control: private, no-store`
  too and pass it as `missing`.
- **Static files are not covered.** A file in your public folder is
  answered before your application, by nginx or by the middleware that
  serves static files: the wall never sees the request. Keep private
  files out of the public folder.
- **A wall can't hide what you send every browser.** A script that names
  a private route has given it away. The check looks for that.
- **It is not authorization.** It hides the list of routes from
  strangers. What a signed-in user may do is still your code's job.

## Protect single records

`/orders/17` should answer its owner. If it answers anyone signed in,
every order can be read by counting. If it answers "forbidden" for
someone else's order and "not found" for a free number, nobody reads an
order but everybody learns which numbers exist.

Put a wall before single records. It runs your own ownership rule
before the record's route, and answers everyone else exactly as for a
record that doesn't exist.

```ruby
# config/initializers/wall.rb: single orders, and not the list at /orders
Rails.application.config.middleware.use SitePaths::Wall,
  match: %r{\A/orders/[^/]+\z},
  allow: lambda { |env|
    number = env["PATH_INFO"][%r{\A/orders/(\d{1,18})\z}, 1]
    !number.nil? && may_read_order?(env.dig("rack.session", "user_id"), number)
  }
```

`may_read_order?` is your application's rule. The wall decides nothing
itself: a wrong rule is wrong here too.

- **Use a pattern for single records.** `under: "/orders"` would also
  keep everyone out of the list at `/orders`.
- **The rule sees every spelling and everything below a record:**
  `/orders/17.json`, `/Orders/17`, `/orders/17/items`. Rails finds the
  order by the first. Have the rule say yes only to a path it parses
  the way your route does, as the inner pattern above does: anything
  else is then kept from everybody, the owner too. If you serve
  `/orders/17.json`, or routes below a record, say so in the rule. The
  `\d{1,18}` limit avoids numbers a database rejects with an error.
- **Say no when there is no record and when nobody is signed in.** A
  rule that compares a missing record's owner with a missing user
  compares `nil` with `nil` and says yes. A stranger then gets your
  route's answer at a free number and the wall's at a real order. The
  check fails where the two differ.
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
- **Decide what happens when the rule fails.** By default a rule that
  raises keeps the caller out, so while your database is down an owner
  is told their own record doesn't exist. Give `undecided` to answer
  "try again" instead:

  ```ruby
  undecided: ->(_env) { [503, { "content-type" => "text/plain" }, ["Try again in a moment"]] }
  ```

  This is safe only if the rule fails the same way for a record that
  exists and one that doesn't, as the one-question rule above does. A
  rule that fails for some records and not others reveals which. If
  the wall sits inside a part that another wall keeps, add the outer
  wall first, so a stranger is kept out before this rule runs.
- **A slow rule is not cut short.** This wall waits as long as the rule
  takes. Give your query a timeout of its own.
- **Signed-out callers get "not found", not "sign in".** A sign-in
  redirect at an order's address says the order exists.
- **A number in a request body is not in the path.** The wall reads
  paths. Run the same rule where you read the body.
- **Lists are your code's job.** What `/orders` shows to whom is not the
  wall's decision.

## The check

The check is part of the JavaScript package and works on a site
written in any language. Run it with `npx`, as in the
[quick start](#quick-start). It asks for each route you name and for
made-up names beside it, as a stranger and as each caller you give it,
and exits with 1 if anything tells a real route from a made-up one.

It can also check single records, given a number that no record has
and what the real record says; forms that reveal who has an account,
or that accept a staff password where everybody signs in; and routes
that answer typed input with an error.

- [The check: every option, what fails, and what it cannot see](https://github.com/webodik/toller-web/blob/main/docs/check.md)
- [Public routes: what they give away, and how to stop it](https://github.com/webodik/toller-web/blob/main/docs/public-routes.md):
  how to fix each of these, a field the form does not declare, and
  what a public route's database connection may read

## Performance

The wall reads the path of every request. For a request outside its
part that is all it does. Measured on Ruby 3.4 without YJIT, in a Linux
container on an Apple M4 Max, with a site behind it that does nothing:

| A request | Takes |
| --- | --- |
| outside the part | 2.6 µs |
| in the part, let in | 2.5 µs |
| in the part, kept out | 2.7 µs |
| a path of 8 KB of escapes | 189 µs |
| a path of 64 long segments | 34 µs |

The last two are the most expensive inputs. Paths are read no deeper
than 64 segments, so a longer one costs no more.

Measure it yourself with `ruby -Ilib bench/run.rb` in the `ruby` folder
of a clone of the repository. Every change is benchmarked against the
last release, on the same machine in the same run, and a slower version
is not released
([`bench/compare.js`](https://github.com/webodik/toller-web/blob/main/bench/compare.js)).

## Tested with

- Ruby 3.3, 3.4 and 4.0.
- Rails 8.1 and Sinatra 4, each behind Puma, with the check asking as a
  stranger, a customer and staff signed in to the framework's own
  session: it fails without the wall and passes with it.
- Every answer of the wall is held to what Rack 3 requires of one.
- Not tested: behind nginx or a CDN, or in front of an API-only
  application.

## Help us test it

We would be glad of help from security experts and developers. Try to
get past the wall, run the check against a staging deployment, and tell
us what you find, above all where we are wrong:
[issues](https://github.com/webodik/toller-web/issues). If you find a way
past a wall, please
[report it privately](https://github.com/webodik/toller-web/security/advisories/new)
first.

## Changes

See [CHANGELOG.md](https://github.com/webodik/toller-web/blob/main/ruby/CHANGELOG.md).

## License

Apache-2.0. See `LICENSE`.
