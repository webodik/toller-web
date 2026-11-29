# site-paths

Stop your site from telling strangers which private routes exist.

If `/admin/reports` answers "sign in" and a made-up address answers
"not found", anybody can tell that your site has a reports page without
seeing a single report. Asking for a list of names gives the list of
what you have. Scanners do that in the first minutes of an attack, and
what they try next is built on it.
[Why hide whether a route exists?](https://github.com/webodik/toller-web/blob/main/docs/why.md)

`site-paths` is two things you can use today, and one more:

| | What it does | What it needs |
| --- | --- | --- |
| [The check](#the-check) | Asks a deployment from outside whether its answers give away which routes a private part has | The deployment's address. The site can be written in anything |
| [The wall](#the-wall) | In your server, answers every path of a private part alike, there or not, for whoever your own code does not let in | Node.js, or a server on `Request` and `Response` |
| [The hand-off](#being-told) | Tells you who came asking | An account at Toller, which is not open to everybody yet |

No dependencies. Types included. Apache-2.0. The wall is there for
[other languages](https://github.com/webodik/toller-web) too.

## Install

```sh
npm install site-paths
```

Node.js 20 or later, with `import`. The package is ES modules, so
`require` takes a Node.js that loads one that way: 20.19 or later of
Node.js 20, 22.12 or later of Node.js 22, and every line after.

## Quick start

**1. Ask your deployment what it gives away.** Name the private part and
one route in it that exists. Use the address your visitors use, so that
the CDN and the hosting in front of your server are asked too.

```sh
npx -p site-paths site-paths-check --url https://staging.shop.example --under /admin --has /admin/reports
```

It asks as a stranger for that route and for made-up names beside it.
If anything tells them apart, it says what and ends with 1.

**2. If it fails, put a wall before the part,** after whatever says who
is signed in and before your routes:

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

`allow` is your own decision about who is let in. `missing` is what
your site answers for a path it does not have; `finalhandler` is what
Express itself answers with. Whoever is not let in gets that answer for
every path under `/admin`, so a route that is there and one that is not
look the same. Staff go on to your routes as before.

**3. Run the check again, and keep it where your tests run.** It fails
when a later change lets an answer tell again.

```yaml
- run: npm ci
- name: The deployment gives no private route away
  run: node_modules/.bin/site-paths-check --url "$PREVIEW_URL" --under /admin --has /admin/reports
  env:
    WALL_STAFF: ${{ secrets.STAFF_SESSION_HEADER }}
```

That runs the check your lockfile names and fetches nothing as the
step runs: what is given the staff's session should be a version you
chose. Make that session for the check alone, on a preview and not on
the site your customers use, and let it run out soon. What the check
writes names the routes you asked it for and says what tells them, so
where the log of your tests is public, as in a public repository, run
it somewhere that is not.

## The wall

A wall runs before your site looks a route up, and asks your function
whether the caller is let in. That order is the point: an answer that
is made to look the same after the route was found can still be told
apart by how long it took.

### Hono

```js
import { wall } from "site-paths";

const keep = wall({ under: "/admin", allow: (request) => isStaff(request) });
app.use(async (c, next) => ((await keep(c.req.raw)) ? c.notFound() : next()));
```

### Next.js 16

```js
// proxy.js: whoever is kept out is sent to a path the site does not
// have, and so gets Next's own page for one.
import { NextResponse } from "next/server";
import { wall } from "site-paths";

const keep = wall({ under: "/admin", allow: (request) => isStaff(request) });

export async function proxy(request) {
  return (await keep(request)) ? NextResponse.rewrite(new URL("/nothing-here", request.url)) : NextResponse.next();
}

export const config = { matcher: ["/admin", "/admin/:path*"] };
```

Next.js marks an answer that was sent elsewhere with a header of its
own (`x-middleware-rewrite`), so a caller can tell that something is
kept there. Which routes exist does not show. The check warns of it.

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

`wall()` gives a function that answers with a `Response` for a caller
it keeps out, and with `null` for a request that is the site's.

### Options

| Option | |
| --- | --- |
| `under` | The start of the part: the path itself and everything below it. `/` is the whole site |
| `match` | In place of `under`: a pattern for the paths to keep, such as `/\.js\.map$/`. It is tried in either case, as a path is read. It is not cut short: a pattern that can take long on a long path is yours to avoid |
| `allow` | Your decision. Only `true` lets a caller in: anything else, an error, or no answer in three seconds keeps the caller out |
| `missing` | What your site answers for a path it does not have. Left out, and where it fails or (with `wall`) returns what is no `Response`, a bare `404` is answered |
| `failed` | Told of what went wrong in `allow` or `missing`, so that a mistake there does not keep your staff out unseen. Left out, it is written with `console.error` |

A wall cannot be made with no part or two, with a start or a pattern
that names nothing, or with no `allow`: a wall that keeps nothing, or
everything by a setting that was not made, is not one to find out
about later.

On Node (`walled`), `allow` and `missing` are given the server's own
request and response. Elsewhere (`wall`), `allow` is given the
`Request` and `missing` returns a `Response`.

### What to know

- **A path is read as the most forgiving server would read it,** so no
  other spelling of it goes round: `/Admin//reports`, `/%61dmin/reports`
  and `/admin;v=1/reports` are all `/admin/reports`.
- **Mounted or not, it reads the whole path.** `app.use(walled(...))`
  and `app.use("/admin", walled(...))` keep the same part.
- **A path that enters the part and leaves it again by dots is kept
  too,** such as `/admin/../reports`: some servers find a route by the
  path as it is written. So is a path of more than 64 segments,
  wherever it leads.
- **No cache may keep what a caller who is kept out is answered.** The
  wall says `cache-control: private, no-store` on it, whatever made the
  answer. What your staff are answered is yours to mark the same: a
  cache in between that keeps it gives it to whoever asks next, and
  never asks the wall.
- **A wall hides which routes its part has, and not that a part is
  kept.** Your site's own `404` may say otherwise of caches than the
  wall's answer does, which tells the two apart; the check notes that
  with a warning and does not fail for it. If it matters to you, have
  your site's page for a missing path say `cache-control: private,
  no-store` as well, and give that page as `missing`.
- **`missing` has to answer.** One that calls the next handler lets the
  caller through to the routes.
- **Where two walls cover a path,** a caller is let in only by both.
- **A wall does not hide what your site sends every browser.** A script
  that names a route has given it away. The check looks for that.
- **It does not stand before** a websocket upgrade, which Node gives to
  no handler, or before anything your platform serves without asking
  your server, such as static files at a CDN.
- **It is no replacement for authorization.** It keeps the list of
  routes from strangers. What a signed-in caller may do is still your
  code's to decide.

### A record that belongs to somebody

A wall can stand before single records as it stands before a part: an
order, an invoice, a file. It runs your application's own rule for who
may read the record, before the record's handler. A caller the rule
turns away gets what your site answers for a record it does not have,
so an order that is another's and a number no order has look the same.

```js
// Express: single orders, and not the list at /orders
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

`mayReadOrder` is the rule your application has for an order, asked
here in one place before every route of one. The wall decides nothing
of its own: a rule that is wrong is wrong here too.

- **The pattern is for single records.** `under: "/orders"` with this
  rule would keep everybody from the list at `/orders` as well.
- **The rule is asked of every spelling, and of what lies below a
  record.** `/Orders/17`, `/orders//17` and `/orders/17/items` all
  come to it. Have it say yes only to a path it reads as your handler
  will, as the pattern inside `allow` does above: whatever else comes
  to it is then kept from everybody, the order's owner too. A site
  with routes below a record, such as `/orders/17/items`, has the rule
  read those as well. The pattern takes a number of at most eighteen
  digits: a longer one is one that a store refuses with an error, at
  every request.
- **Have the rule say no where there is no record, and where nobody
  is signed in.** A rule that compares the owner of an order that is
  not there with a caller who is not signed in compares nothing with
  nothing, and says yes. The check finds it where the two answers
  differ: a stranger is then answered by your route at a number no
  order has, and by the wall at an order.
- **It asks your store at every request for a record,** let in or not.
  Ask for the record and its owner in one question, so that an order
  that is another's and a number no order has go the same way through
  the store. The check measures whether the time tells.
- **Whoever is signed out is answered as for a record that is not
  there,** and is not sent to sign in: an answer that says "sign in"
  at an order's address says that the order is there.
- **A number in a request's body is not in its path.** The wall reads
  paths. Run the same rule where the body is read.
- **A list is your code's.** What `/orders` shows to whom is not the
  wall's to decide.

## The check

```sh
WALL_STAFF="cookie: session=…" WALL_CUSTOMER="cookie: session=…" \
  node_modules/.bin/site-paths-check --url https://staging.shop.example \
    --under /admin --has /admin/reports --has /admin/export.csv --customer-can /account
```

That is the check as your project has it installed. Where the site is
no JavaScript project, `npx -p site-paths@0.1.9 site-paths-check` runs
it: name the version, so that what is given a session is a version you
chose and not whichever is the newest that day. Without `-p
site-paths` npm is asked for a package named as the command is, which
is [one of ours](../site-paths-check) that says where the check is and
checks nothing.

It asks for each route you name with `--has` and for two made-up names
of the same shape beside it, or for the names you give with
`--has-not`, twenty times each and in no order, and follows no
redirect. It asks as a stranger, and as a customer and as
staff when it is given what each sends. The site it asks can be written
in any language.

| Option | |
| --- | --- |
| `--url` | The deployment |
| `--under` | The start of the private part |
| `--has` | A route in it that exists. Repeat it for more |
| `--has-not` | A name in it that is not there, to hold the routes of its folder against in place of made-up names: beside a record's number, a number no record has. Repeat it for more. With two, what differs from one such name to another is left out of what is compared |
| `--shows` | Something the route named before it says when its answer is the one that was meant, and that no other answer says. Whoever is let in and answered without it, at first or after others have asked, was answered with something else, and whoever is kept out and answered with it was given it. It needs `WALL_STAFF`. Never written out |
| `--customer-can` | A route an ordinary signed-in customer is answered at |
| `--rounds` | How often each path is asked for. 20 unless said |
| `--timing fail\|warn\|off` | What a difference in time counts as. `warn` where the way to the deployment is uneven |
| `--ignore` | A header to leave out of what is compared. Repeat it for more. A header that is another with nearly every answer, as the name of a request is, is left out by itself and said to be |
| `WALL_STAFF`, `WALL_CUSTOMER` | In the environment: what each sends, as one header line. Never written out |

It ends with **1** when something tells a route that is there from the
names beside it:

- the status, the headers or the body of an answer, or how often each
  answer comes, to `GET` and, a few times, to `HEAD` and `OPTIONS`;
- the same when each path is asked for with its last slash the other
  way: a framework that sends `/admin/reports` on to `/admin/reports/`
  where that is a route has said that it is one;
- how long an answer takes, when the difference is more than a fifth of
  a millisecond and more than chance gives;
- a number that the site says of each answer, such as the time a
  framework says the answer took (`X-Runtime`), when it lies higher or
  lower at a route than at the names beside it, more than chance gives,
  and does so again when they are asked anew;
- the staff being kept out, or answered with something else than a
  route was said to show, or a route being served to whoever asks, or
  whoever is kept out being answered with what the route shows;
- a caller you named being sent to sign in: what it sends has run out,
  and nothing was checked as that caller;
- the staff no longer being answered once somebody else has asked,
  which is a cache in between keeping the other's answer.

**For a record,** say what the check cannot make up: a number of the
same shape that no record has, and something the record says. Give the
record's owner as the caller who is let in, and another customer as
the customer.

```sh
WALL_STAFF="cookie: session=…" WALL_CUSTOMER="cookie: session=…" \
  node_modules/.bin/site-paths-check --url https://staging.shop.example \
    --under /orders --has /orders/17 --shows A-1042 --has-not /orders/990001 --has-not /orders/990002 \
    --customer-can /account
```

A made-up name beside a number is no number and may never come to the
record's handler. Held against one, a site can pass that answers a
number which is taken otherwise than one which is free, and a site can
fail that tells nothing of its records. Run it a second time the other
way round, with the other customer's own record, so that each is shown
their own and kept from the other's.

What the record says is to be something no other answer of your site
says, as its reference is: it is looked for in every answer to the
owner, at first and after the others have asked, and an answer to
anybody else that has it fails. `--customer-can` names a page the
other customer is answered at: a customer whose session has run out is
a stranger, and without it nothing shows that they are not.

It **warns**, without failing, when a caller can tell that something is
kept there at all, when an answer says a cache may keep it, and when
something your site gives to anybody names a kept route: the page at
`/`, a script it loads, a script's source map, `/robots.txt`,
`/sitemap.xml`, or the list of an interface's routes that a framework
publishes (`/openapi.json`, `/swagger.json`, `/v3/api-docs`).

It ends with **0** when nothing tells, and with **2** when it was not
told what to check. A pass says that nothing told in what it asked: a
warning still matters, and so does a caller you did not have it ask as.

What it cannot see: a difference in time below a fifth of a
millisecond, which somebody who asks thousands of times may still
measure, and anything a caller learns from what the check did not
fetch.

The same check is a function, for a test of your own:
`import { check } from "site-paths/check"`.

## Being told

The wall keeps a caller out. The hand-off tells you that one came.

It needs an account at Toller, a hosted service that tells a site's
owner who asked in a part that a wall keeps, and who asked for paths
that nothing legitimate asks for, such as `/.env` or `/backup.zip`.
Toller is not open to everybody yet: to ask for an account,
[open an issue](https://github.com/webodik/toller-web/issues).

For a caller a wall kept out, what leaves your server is that somebody
asked in the part, from which address and with which browser name: not
the path and not its query. For a caller your site lets in, nothing
leaves. A wall before single records says where it is told
(`told: "/orders/"`), so that nothing of what else is asked under that
start leaves either. Nothing in this package's code, and nothing it sends or
answers, names the service.
[The hand-off: how to put it in, what it sends and how it behaves](https://github.com/webodik/toller-web/blob/main/docs/hand-off.md).

## What it costs

A wall reads the path of every request, and for a request outside its
part that is all it does. Measured on Node.js 26 on an Apple M4 Max,
in millionths of a second, with a site behind that does nothing, so
that the time is the package's own:

| A request | The wall for Node (`site-paths/node`) | The wall on `Request` and `Response` |
| --- | --- | --- |
| outside the part | 0.43 µs | 0.27 µs |
| in the part, from a caller who is let in | 0.48 µs | 0.33 µs |
| in the part, from a caller who is kept out | 0.85 µs | 1.10 µs |
| with a path of 8 KB of escapes | 15 µs | 12 µs |
| with a path of 64 long segments | 7.7 µs | 7.3 µs |

The last two are the addresses that cost a wall the most. It reads no
path further than 64 segments, so a longer one costs no more. The hand-off takes 0.51 µs of a request
that is the site's own on Node, and 0.41 µs elsewhere.

To measure it on your machine, in a copy of this repository:

```sh
node bench/run.js
```

Every change is measured against the last release, both on the same
machine in the same run, and a version that is slower is not released
([`bench/compare.js`](https://github.com/webodik/toller-web/blob/main/bench/compare.js)).

## What it was tried on

Node.js 20, 22, 24 and 26, on every change. The wall with Express 5,
Hono 4 and Next.js 16, each with the check: without the wall the check
fails, with it the check passes. A wall before single records is in
the package's tests on Node's own server, and was tried by hand on
Express 5, Hono 4 and Next.js 16, with the check both ways round. The
wall and the hand-off are written
against the platform's own `Request` and `Response`, and have not yet
been run on a runtime other than Node.js.

## Changes

**0.1.9.** The check holds a record against a name you give as not
there (`--has-not`), where it held every route against made-up names of
letters: beside an order's number those never come to the order's
handler, so a site passed that answers a number which is taken
otherwise than one which is free. It is told what a route says
(`--shows`), and fails where whoever is let in is answered without it,
at first or after others have asked, and where whoever is kept out is
answered with it: it took any answer for the one that was meant. It
says when a customer was named and nothing shows that the site takes
what they send. What follows a word of the command is its value as it
is written, and a count of rounds that is no whole number above nought
is refused, where it ended in an error of the program's.

A wall in a hand-off can say where the owner is told of it (`told`).
What else is asked under that path is then the site's and nothing of it
leaves, where a start of the list that is wider than the wall passed it
on with its query.

A wall's pattern is tried in either case. A path is read in small
letters, so a pattern with a capital letter in it fitted nothing, and
its wall kept nothing: if a pattern of yours has one, update. A wall
that names its part with `under` was never so.

**0.1.8.** The instructions are mended, and nothing in the package's
code is changed. The README said `import` or `require` on Node.js 20 or
later, and `require` fails on a Node.js that loads no ES module that
way: it takes 20.19 or later of Node.js 20, or 22.12 or later of
Node.js 22. And the README of 0.1.7 named the check of 0.1.6 for a
site that is no JavaScript project: a README names the check of the
version it is in.

**0.1.7.** Where a caller you named is sent to sign in, the check
writes the path it was sent to and not what follows the path: the
address of a sign-in may hold what is one caller's own, and what the
check writes may be read by more than you.

What you give the check and the hand-off, the deployment, the part, a
route and the address, is read in the time its length takes. A long
run of slashes in one, or of dots in a route's name, took the square
of it: seconds for a hundred thousand. No request reached that
reading. What the walls and the hand-off keep and answer is the same.

**0.1.6.** A way past a wall on Node is closed. A server may be asked
with the whole address, as a proxy is: `GET
http://shop.example/admin/%2e%2e/users`. Express finds the route by the
path in it, and a wall read that path only with its dots resolved, so a
route with a parameter right inside a part was reached past the wall,
in every version before this one. A wall on Node now reads the path of
such a request as it was written, and what a request names where a
host stands is no part of what it reads: update from any earlier
version.

The hand-off on Node takes a path of its list however it begins:
`//.env` was the site's to answer.

The package takes less of a request. On Node a request outside a
wall's part took 4.1 µs and takes 0.4 µs: no `Request` of the
platform's is made for it. A path is read in a third of the time, and
an address of 8 KB of escapes in 15 µs where it took 300 µs. A decision
that is made at once is not waited for with a timer. On Node the bare
`404` is written in one piece and says how long it is, where it was
sent in chunks.

The check compares a number that a site says of each answer, such as
`X-Runtime`, as a number. It compared it as text, which failed a site
that told nothing once it was asked more often than the header has
values, and passed one whose routes the number told.

**0.1.5.** A wall whose start or pattern names nothing is refused when
it is made: `under: ""` kept the whole site. What a `missing` of your
own answers says `cache-control: private, no-store`, whatever it said
of caches itself; where it returns what is no `Response`, the bare
`404` is answered. What goes wrong in `allow` or `missing` is told to
`failed`, and written with `console.error` where there is none.

## License

Apache-2.0: see `LICENSE`.
