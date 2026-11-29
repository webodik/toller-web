# site_paths

Stop your site from telling strangers which private routes exist.

If `/admin/reports` answers "sign in" and a made-up address answers
"not found", anybody can tell that your site has a reports page without
seeing a single report. Asking for a list of names gives the list of
what you have. Scanners do that in the first minutes of an attack, and
what they try next is built on it.
[Why hide whether a route exists?](https://github.com/webodik/toller-web/blob/main/docs/why.md)

This is the wall for Ruby: in your server, it answers every path of a
private part alike, there or not, for whoever your own code does not
let in. It is Rack middleware, for Rails, Sinatra and whatever else
speaks Rack.

No dependencies. Apache-2.0.

## Install

```ruby
# Gemfile
gem "site_paths"
```

Ruby 3.3 or later.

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

**2. If it fails, put a wall before your routes.** On Rails:

```ruby
# config/initializers/wall.rb
Rails.application.config.middleware.use SitePaths::Wall,
  under: "/admin",
  allow: ->(env) { env.dig("rack.session", "role") == "staff" }
```

`allow` is your own decision about who is let in. Whoever is not gets
the same plain `404` for every path under `/admin`, so a route that is
there and one that is not look the same, and the request never reaches
your routes. Staff go on to your routes as before.

**3. Run the check again, as your staff as well, and keep it where
your tests run.** It fails when a later change lets an answer tell
again. Asked as a stranger alone it passes where a mistake in `allow`
keeps everybody out, your staff among them, so give it what one of the
staff sends:

```sh
WALL_STAFF="cookie: _shop_session=..." npx -p site-paths@0.1.10 site-paths-check --url https://staging.shop.example --under /admin --has /admin/reports
```

The version is named so that what is given a session of your staff's
is a version you chose, and not whichever is the newest that day. Make
that session for the check alone, on a preview and not on the site
your customers use, and let it run out soon. What the check writes
names the routes you asked it for and says what tells them, so run it
where the log is yours alone to read.

## What a wall keeps

Routes of your application: requests that reach it. A file in your
public folder is answered before that, by nginx or by the middleware
that serves such files: a wall never sees those requests. Keep what is
private out of the public folder.

## Rails

Added in a file of `config/initializers`, the wall is at the end of the
middleware: after the session's and after whatever your gems add, and
before the routes are looked up. `bin/rails middleware` shows the
order.

- **`allow` is called with the request's environment.** The session is
  `env["rack.session"]`, read as your controllers read it. Reading it
  makes no session: a stranger who is kept out leaves none and gets no
  cookie. `env.dig("rack.session", "role")` answers `nil` where there
  is no session at all, as in an application that is an API only.
- **Who is signed in by a library** is where its middleware left it.
  Devise's is before the wall, and `env["warden"]` is there.
- **An API that signs its callers in by a token** mostly does so in its
  controllers, which run after a route was found. Before that nothing
  has read the token: have `allow` read it, from
  `env["HTTP_AUTHORIZATION"]`, with what your controllers read it
  with.
- **Rails finds a route by more than one spelling.** `/admin/users/`,
  `/admin/users.json` and `/admin//users` all reach the route at
  `/admin/users`, and `/admin/%2e%2e/users` reaches a route with a
  parameter. A wall keeps each. It keeps the start of the part with the
  name of a format after it as well: to Rails, `/admin.json` is the
  route at `/admin`.
- **To answer with your site's own page for a missing path,** the one
  in `public/404.html`, give it as `missing`:

  ```ruby
  nothing_here = ActionDispatch::PublicExceptions.new(Rails.public_path)
  Rails.application.config.middleware.use SitePaths::Wall,
    under: "/admin",
    allow: ->(env) { env.dig("rack.session", "role") == "staff" },
    missing: ->(env) { nothing_here.call(env.merge("PATH_INFO" => "/404")) }
  ```

- **Where your staff sign in** has to be outside the part, or let in by
  `allow` for everybody: nobody can sign in at a page they are kept
  from.

## Sinatra

```ruby
require "site_paths"

use SitePaths::Wall, under: "/admin", allow: ->(env) { env.dig("rack.session", "role") == "staff" }
```

Sinatra runs what is given to `use` after its own middleware, the
session's among it, and before its routes. With sessions on, Sinatra
itself answers every request with a session cookie, whether a wall
keeps the caller out or not. Sinatra's own page for a path it does not
have, as a deployment gives it, is this:

```ruby
missing: ->(_env) { [404, { "content-type" => "text/html;charset=utf-8" }, ["<h1>Not Found</h1>"]] }
```

Sinatra's own answer carries one header more, `x-cascade`, by which it
passes a request it does not know on to another application. A wall's
answer does not: a request that is kept out is passed on to nobody.

## Rack

A wall goes around everything that finds routes. Where Rack tries one
application after another (`Rack::Cascade`), it goes around all of
them: Rack tries the next application where one answers `404`, which is
what a wall answers.

## What it hides, and what it does not

A wall hides which routes its part has. It does not hide that a part is
kept: what a caller who is kept out gets says `cache-control: private,
no-store`, so that a cache between does not give it to whoever asks
next, the staff among them, and your site's own `404` may say
otherwise. The check notes that with a warning and does not fail for
it. If that matters to you, have your site's page for a missing path
say the same of caches, and give that page as `missing`.

Your answers to the staff are yours to keep from caches, with
`cache-control: private` or `no-store`. A cache in front of the site
that keeps one gives it to whoever asks next, and never asks the wall.

## A record that belongs to somebody

A wall can stand before single records as it stands before a part: an
order, an invoice, a file. It runs your application's own rule for who
may read the record, before the record's route. A caller the rule
turns away gets what your site answers for a record it does not have,
so an order that is another's and a number no order has look the same.

```ruby
# config/initializers/wall.rb: single orders, and not the list at /orders
Rails.application.config.middleware.use SitePaths::Wall,
  match: %r{\A/orders/[^/]+\z},
  allow: lambda { |env|
    number = env["PATH_INFO"][%r{\A/orders/(\d{1,18})\z}, 1]
    !number.nil? && may_read_order?(env.dig("rack.session", "user_id"), number)
  }
```

`may_read_order?` is the rule your application has for an order, asked
here in one place before every route of one. The wall decides nothing
of its own: a rule that is wrong is wrong here too.

- **The pattern is for single records.** `under: "/orders"` with this
  rule would keep everybody from the list at `/orders` as well.
- **The rule is asked of every spelling, and of what lies below a
  record.** `/orders/17.json`, `/Orders/17` and `/orders/17/items` all
  come to it, and Rails finds the order by the first. Have it say yes
  only to a path it reads as your route will, as the pattern inside
  `allow` does above: whatever else comes to it is then kept from
  everybody, the order's owner too. A site that serves an order as
  `/orders/17.json` says so in the rule, and so does one with routes
  below a record, such as `/orders/17/items`. The pattern takes a
  number of at most eighteen digits: a longer one is one that a store refuses with an
  error, at every request.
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
- **A rule that fails is a no, unless you say otherwise.** A rule
  that raises keeps the caller out, the record's owner among them:
  while your store is down, an owner is answered as for a record that
  is not there. `undecided` is your answer for that in its place, a
  page that says to try again:

  ```ruby
  undecided: ->(_env) { [503, { "content-type" => "text/plain" }, ["Try again in a moment"]] }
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

| Option | |
| --- | --- |
| `under` | The start of the part, as a visitor asks for it: the path itself and everything below it, however a request spells it. `/` is the whole site |
| `match` | A pattern for the paths that are kept, in place of `under`: `%r{\A/(en\|de)/admin(/\|\z)}` for a part under each language. It is tried in either case, as a path is read. It is given a second for a path unless it has a time limit of its own (`Regexp.new(source, timeout: 2)`): a path it runs out of time on is kept |
| `allow` | Your decision, called with the request's environment. Only `true` itself lets a caller in: anything else keeps the caller out, and so does whatever goes wrong in it, a mistake too. What went wrong is written to `rack.errors`, where your server writes what goes wrong. It is not cut short, so give what it asks a time limit of its own |
| `missing` | A Rack application that answers a caller who is kept out, in place of the plain `404`. It is called with the request's environment as it came, and is not your site: nothing that is kept out is passed on to it. Where it fails or answers with no response Rack takes, the plain `404` is answered, and what went wrong is written as for `allow` |
| `undecided` | For a wall with `match`: a Rack application that answers where your decision could not be had, since `allow` failed, as a page that says to try again (`503`). Left out, such a caller is kept out as any other. Under a part it is refused: there it would say that the part is kept. Where it fails or answers with no response Rack takes, the caller is kept out. Whatever answers, no cache may keep it |

A wall cannot be made with no part or two, with a start or a pattern
that names nothing, or with no `allow`: a wall that keeps nothing, or
everything by a setting that was not made, is not one to find out
about later.

## How a path is read

A wall keeps a path that stands in its part at any point as it is read,
segment by segment, and not only where it ends: `/admin/../users` is
kept by a wall under `/admin`, since a server that does not resolve
dots finds a route by it. Escapes are decoded, a backslash or a doubled
slash is one slash, what follows a semicolon in a segment is left out,
and the letters A to Z are made small. A path of more than 64 segments
is kept by every wall. `SitePaths.plain` gives a path as it is read.

An application mounted below another keeps its part whether `under`
names it from the top of the site or from where the application is
mounted.

The reading is held to the two lists in
[`vectors`](https://github.com/webodik/toller-web/tree/main/vectors),
which the walls for every language share.

## What it costs

The wall reads the path of every request, and for a request outside
its part that is all it does. Measured on Ruby 3.4 without YJIT, in a
Linux container on an Apple M4 Max, in millionths of a second, with a
site behind that does nothing, so that the time is the wall's own:

| A request | Takes |
| --- | --- |
| outside the part | 2.6 µs |
| in the part, from a caller who is let in | 2.5 µs |
| in the part, from a caller who is kept out | 2.7 µs |
| with a path of 8 KB of escapes | 189 µs |
| with a path of 64 long segments | 34 µs |

The last two are the addresses that cost a wall the most. It reads no
path further than 64 segments, so a longer one costs no more.

To measure it on your machine, in a copy of this repository:

```sh
ruby -Ilib bench/run.rb
```

Every change is measured against the last release, both on the same
machine in the same run, and a version that is slower is not released
([`bench/compare.js`](https://github.com/webodik/toller-web/blob/main/bench/compare.js)).

## What it was tried on

Ruby 3.3, 3.4 and 4.0. Rails 8.1 and Sinatra 4, each behind Puma and
asked by the check as a stranger, a customer and the staff, who sign in
to the framework's own session: without the wall the check fails, with
it the check passes. Every answer of a wall is held to what Rack 3 asks
of one. It was not put behind nginx or a CDN here, and not before an
application that is an API only.

## Changes

**0.1.3.** A wall with a pattern may be given an answer for a decision
that could not be had (`undecided`): where `allow` fails, it is given
in place of the answer that nothing is there, so that the owner of a
record is not told that it is gone while the store is down. It is kept
by no cache. Left out, a wall does as it did. The README says how a
rule for a record asks its store, and where to read what else a route
for everybody gives away.

**0.1.2.** A wall's pattern is tried in either case. A path is read in
small letters, so a pattern with a capital letter in it fitted nothing,
and its wall kept nothing: if a pattern of yours has one, update. A
wall that names its part with `under` was never so. The README says
how a wall stands before single records, such as an order by its
number, with your application's own rule for who may read one.

**0.1.1.** The wall takes less of a request: 2.6 µs where it took
4.0 µs for a path outside its part, and 0.2 ms where it took 1.8 ms for
an address of 8 KB of escapes, which Ruby's own `cgi/escape` now reads.
Nothing that the wall keeps or answers has changed.

## License

Apache-2.0: see `LICENSE`.
