# site-paths for JavaScript

Stop your site from telling attackers which private routes and records
exist.

`site-paths` is Toller's open-source toolkit for the first step of an
attack: finding out what a site has. It makes that step expensive, or
gives it nothing. No dependencies. Types included. Apache-2.0.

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
| [The wall](#the-wall) | Middleware that runs before your router. Callers you don't let in get your normal "not found" for every path of a private part, whether the route exists or not | Node.js, or any server on `Request`/`Response` |
| [The check](#the-check) | A command that asks a deployment from outside and fails if any answer gives a private route away | The deployment's address. The site can be written in any language |
| [The hand-off](#alerts) | Tells you who came probing | An account at Toller's hosted service, which is not open to everybody yet |

The wall also exists for
[Python, Ruby, Rust, Go and PHP](https://github.com/webodik/toller-web).

## Install

```sh
npm install site-paths
```

Node.js 20 or later. The package is ES modules. To load it with
`require`, use Node.js 20.19+, 22.12+ or any later line.

## Quick start

**1. Ask your deployment what it gives away.** Name the private part and
one route in it that exists. Use the address your visitors use, so the
CDN and hosting in front of your server are asked too.

```sh
npx -p site-paths site-paths-check --url https://staging.shop.example --under /admin --has /admin/reports
```

It asks as a stranger for that route and for made-up names beside it.
If anything tells them apart, it says what and exits with 1.

**2. If it fails, add a wall.** Put it after whatever identifies the
signed-in user and before your routes:

```js
// Express
import finalhandler from "finalhandler";
import { walled } from "site-paths/node";

app.use(
  walled({
    under: "/admin",
    allow: (request) => request.user?.role === "staff",
    missing: (request, response) => finalhandler(request, response)(),
  }),
);
```

- `allow` is your decision about who is let in.
- `missing` is what your site answers for a path that doesn't exist.
  `finalhandler` is Express's own 404.

Everyone else now gets that 404 for every path under `/admin`. Staff
reach your routes as before.

**3. Run the check again, and keep it in CI.** It fails if a later
change starts leaking again.

```yaml
- run: npm ci
- name: The deployment gives no private route away
  run: node_modules/.bin/site-paths-check --url "$PREVIEW_URL" --under /admin --has /admin/reports
  env:
    WALL_STAFF: ${{ secrets.STAFF_SESSION_HEADER }}
```

This runs the version your lockfile pins. Give it a staff session made
for the check alone, on a preview deployment, that expires soon. The
output names the routes you asked about, so don't run it where logs
are public.

## The wall

The wall runs before your site looks a route up. That order is the
point: an answer made to look the same *after* routing can still be
told apart by how long it took.

### Express and Node's `http`

```js
import { walled } from "site-paths/node";

app.use(walled({ under: "/admin", allow: (request) => request.user?.role === "staff" }));
```

`walled()` returns a `(request, response, next)` handler. `allow` and
`missing` get the server's own request and response.

### Hono

```js
import { wall } from "site-paths";

const keep = wall({ under: "/admin", allow: (request) => isStaff(request) });
app.use(async (c, next) => ((await keep(c.req.raw)) ? c.notFound() : next()));
```

### Next.js 16

```js
// proxy.js: callers who are kept out are sent to a path the site does
// not have, so they get Next's own 404 page.
import { NextResponse } from "next/server";
import { wall } from "site-paths";

const keep = wall({ under: "/admin", allow: (request) => isStaff(request) });

export async function proxy(request) {
  return (await keep(request)) ? NextResponse.rewrite(new URL("/nothing-here", request.url)) : NextResponse.next();
}

export const config = { matcher: ["/admin", "/admin/:path*"] };
```

Next.js adds its own header (`x-middleware-rewrite`) to a rewritten
answer, so a caller can tell that *something* is kept there. Which
routes exist does not show. The check warns about it.

### Anything on `Request` and `Response`

```js
import { wall } from "site-paths";

const staff = wall({
  under: "/admin",
  allow: (request) => isStaff(request),
  missing: (request) => notFound(request),
});

export default {
  async fetch(request, env) {
    return (await staff(request)) ?? site(request, env);
  },
};
```

`wall()` returns a function that resolves to a `Response` for a caller
it keeps out, and to `null` when the request is your site's to answer.

### Options

| Option | |
| --- | --- |
| `under` | The start of the private part: that path and everything below it. `/` is the whole site |
| `match` | Instead of `under`: a `RegExp` for the paths to keep, such as `/\.js\.map$/`. Matched case-insensitively, because paths are compared in lower case. Not time-limited: avoid patterns that are slow on long input |
| `allow` | Your decision. Only `true` lets a caller in. Anything else, or an error, keeps the caller out. An awaited decision that takes more than 3 seconds also keeps the caller out; a synchronous one is never cut short |
| `missing` | What your site answers for a path that doesn't exist. Optional: without it, or if it fails, a bare `404` is sent |
| `undecided` | Only with `match`: what to answer when `allow` threw or timed out, such as a "try again" page with `503`. Optional: without it such callers are kept out like anyone else. See [single records](#protect-single-records) |
| `patience` | Milliseconds an awaited `allow` may take. Default `3000` |
| `failed` | Called with any error from `allow`, `missing` or `undecided`, so a bug there doesn't lock your staff out unseen. Default: `console.error` |

A wall refuses to be created with no part or two, with a start or
pattern that is empty, or with no `allow`. A wall that keeps nothing,
or everything because of an unset variable, should fail loudly at
startup.

### Good to know

- **Paths are normalized as the most forgiving server would read them.**
  `/Admin//reports`, `/%61dmin/reports` and `/admin;v=1/reports` are all
  `/admin/reports`, so no alternate spelling gets past.
- **Mounting doesn't change the part.** `app.use(walled(...))` and
  `app.use("/admin", walled(...))` keep the same paths.
- **Paths that leave the part with dots are kept too,** such as
  `/admin/../reports`, because some servers route on the path as
  written. So is any path deeper than 64 segments.
- **Kept-out answers are never cached.** The wall sets
  `cache-control: private, no-store` on them. Mark your staff's answers
  the same way: a cache in between would serve them to the next caller
  without asking the wall.
- **A wall hides which routes exist, not that a part is private.** If
  your site's own 404 has different cache headers than the wall's
  answer, a caller can tell the two apart. The check warns about this.
  To close it, give your 404 page `cache-control: private, no-store`
  and pass it as `missing`.
- **`missing` must answer.** If it calls the next handler, the caller
  reaches your routes.
- **Overlapping walls:** a caller must be let in by all of them.
- **A wall can't hide what you send every browser.** A script that names
  a private route has given it away. The check looks for that.
- **Not covered:** websocket upgrades (Node gives them to no handler)
  and anything your platform serves without calling your server, such
  as static files on a CDN.
- **It is not authorization.** It hides the list of routes from
  strangers. What a signed-in user may do is still your code's job.

## Protect single records

`/orders/17` should answer its owner. If it answers anyone signed in,
every order can be read by counting. If it answers "forbidden" for
someone else's order and "not found" for a free number, nobody reads an
order but everybody learns which numbers exist.

Put a wall before single records. It runs your own ownership rule
before the handler, and answers everyone else exactly as for a record
that doesn't exist.

```js
// Express: single orders, not the list at /orders
app.use(
  walled({
    match: /^\/orders\/[^/]+$/,
    allow: (request) => {
      const number = request.path.match(/^\/orders\/(\d{1,18})$/)?.[1];
      return number !== undefined && mayReadOrder(request.user, number);
    },
    missing: (request, response) => finalhandler(request, response)(),
  }),
);
```

`mayReadOrder` is your application's rule. The wall decides nothing
itself: a wrong rule is wrong here too.

- **Use a pattern for single records.** `under: "/orders"` would also
  keep everyone out of the list at `/orders`.
- **The rule sees every spelling and everything below a record:**
  `/Orders/17`, `/orders//17`, `/orders/17/items`. Have it say yes only
  to a path it parses the way your handler does, as the inner pattern
  above does. Anything else is then kept from everybody. The
  `\d{1,18}` limit avoids numbers a database would reject with an
  error.
- **Say no when there is no record and when nobody is signed in.** A
  rule that compares a missing record's owner with a missing user
  compares `undefined` with `undefined` and says yes.
- **Ask your database one question: does this caller have a record
  with this number?**
  `SELECT EXISTS (SELECT 1 FROM orders WHERE customer_id = $1 AND id = $2)`,
  over an index on both columns. Asking *whose* the record is takes a
  different path for someone else's record than for a free number. We
  measured that difference at 3 millionths of a second in PostgreSQL;
  asked the first way, nothing showed
  ([measurement](https://github.com/webodik/toller-web/blob/main/docs/public-routes.md#ask-the-database-one-question)).
- **Decide what happens when the rule fails or is slow.** By default a
  rule that throws, or an awaited rule that takes over 3 seconds, keeps
  the caller out, so while your database is down an owner is told their
  own record doesn't exist. Give `undecided` to answer "try again"
  instead:

  ```js
  undecided: (request, response) => {
    response.statusCode = 503;
    response.end("Try again in a moment");
  },
  ```

  This is safe only if the rule fails the same way for a record that
  exists and one that doesn't, as the one-question rule above does. A
  rule that fails for some records and not others reveals which. If
  the wall sits inside a part that another wall keeps, put the outer
  wall first.
- **Signed-out callers get "not found", not "sign in".** A sign-in
  redirect at an order's address says the order exists.
- **A number in a request body is not in the path.** The wall reads
  paths. Run the same rule where you read the body.
- **Lists are your code's job.** What `/orders` shows to whom is not the
  wall's decision.

## The check

```sh
WALL_STAFF="cookie: session=…" WALL_CUSTOMER="cookie: session=…" \
  node_modules/.bin/site-paths-check --url https://staging.shop.example \
    --under /admin --has /admin/reports --has /admin/export.csv --customer-can /account
```

It asks for each route you name and for made-up names beside it, twenty
times each in random order, as a stranger and as each caller you give
it. It exits with **1** if anything tells a real route from a made-up
one: status, headers, body, how often each answer comes, or response
time. It works on a site written in any language.

Outside a JavaScript project, run it with a pinned version:

```sh
npx -p site-paths@0.1.12 site-paths-check --help
```

It can also check:

- **single records**, with a second account (`--has-not`, `--shows`);
- **sign-in and sign-up forms**, for answers that reveal who has an
  account (`--alike`);
- **routes that take typed input**, for error pages that leak
  (`--typed`).

[The check: every option, what fails, and what it cannot see](https://github.com/webodik/toller-web/blob/main/docs/check.md).

The same checks are functions for your own tests:
`import { check, alike, typed } from "site-paths/check"`.

## Alerts

The wall keeps a caller out. The hand-off tells you that one came.

It needs an account at Toller's hosted service, which tells a site's
owner who probed a private part, and who asked for paths nothing
legitimate asks for, such as `/.env` or `/backup.zip`. Toller is not
open to everybody yet:
[open an issue](https://github.com/webodik/toller-web/issues) to ask.

For a caller the wall kept out, what leaves your server is that someone
asked in that part, their address and browser name. Not the path, not
the query. For a caller you let in, nothing leaves.
[The hand-off: setup, what it sends, how it behaves](https://github.com/webodik/toller-web/blob/main/docs/hand-off.md).

## Performance

A wall reads the path of every request. For a request outside its part
that is all it does. Measured on Node.js 26 on an Apple M4 Max, with a
site behind it that does nothing:

| A request | `site-paths/node` | `site-paths` (`Request`/`Response`) |
| --- | --- | --- |
| outside the part | 0.43 µs | 0.27 µs |
| in the part, let in | 0.48 µs | 0.33 µs |
| in the part, kept out | 0.85 µs | 1.10 µs |
| a path of 8 KB of escapes | 15 µs | 12 µs |
| a path of 64 long segments | 7.7 µs | 7.3 µs |

The last two are the most expensive inputs. Paths are read no deeper
than 64 segments. The hand-off adds 0.51 µs to a request that is your
site's own on Node, 0.41 µs elsewhere.

Measure it yourself with `node bench/run.js` in a clone of the
repository. Every change is benchmarked against the last release, and a
slower version is not released
([`bench/compare.js`](https://github.com/webodik/toller-web/blob/main/bench/compare.js)).

## Tested with

- Node.js 20, 22, 24 and 26, on every change.
- The wall behind Express 5, Hono 4 and Next.js 16, each with the
  check: it fails without the wall and passes with it.
- A wall for single records: in the package's tests on Node's own
  server, and by hand on Express 5, Hono 4 and Next.js 16.
- The form check: by hand on the sign-in forms of Django 6.1, Rails 8.1
  and Laravel 13, with their CSRF protection on.

The wall and the hand-off are written against the platform's
`Request` and `Response`, and have not yet been run on a runtime other
than Node.js.

## Help us test it

We would be glad of help from security experts and developers. Try to
get past the wall, run the check against a staging deployment, and tell
us what you find, above all where we are wrong:
[issues](https://github.com/webodik/toller-web/issues). If you find a way
past a wall, please
[report it privately](https://github.com/webodik/toller-web/security/advisories/new)
first.

## Changes

See [CHANGELOG.md](https://github.com/webodik/toller-web/blob/main/js/CHANGELOG.md).

## License

Apache-2.0. See `LICENSE`.
