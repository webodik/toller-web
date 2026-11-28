# site-paths

Three things for a site's own server:

- [The check](#the-check) asks a deployment from outside whether its
  answers give away which routes a part of the site has.
- [A wall](#a-wall) keeps such a part from whoever the site does not
  let in: a route that is there and one that is not are answered alike.
- [The hand-off](#the-hand-off) hands a few chosen paths of a site over
  to be answered elsewhere, so that the site's owner is told who asks
  for them. Every other request is the site's, and is not touched.

The check and the wall need this package and nothing else: no account,
no address and no key. The hand-off needs two values from Toller, a
hosted service that tells a site's owner who asked for the paths the
site hands over, and who asked in a part that a wall keeps. Toller is
not open to everybody yet: to ask for an account,
[open an issue](https://github.com/webodik/toller-web/issues). Nothing
in this package's code, and nothing it sends or answers, names that
service: a site that uses it says so nowhere.

```sh
npm install site-paths
```

It depends on nothing else. It is tested on Node.js 20 to 26. The wall
and the hand-off are written against the platform's own `Request` and
`Response`, and have not yet been run on another runtime.

## The check

Whether a deployment keeps a part is checked from outside, by asking
it. The check needs nothing but the deployment's address and can run
wherever the site's own tests run:

```sh
WALL_STAFF="cookie: session=…" WALL_CUSTOMER="cookie: session=…" \
  site-paths-check --url https://preview.shop.example --under /admin --has /admin/users --customer-can /account
```

In a project that has the package the command is
`npx site-paths-check`. It asks as a stranger, and as a customer and as
staff where it is told what each sends, for routes the part has (`--has`) and for two made-up
names of the same shape beside each, twenty times each and in no order,
with nothing followed. Each route is held against the names beside it,
so that one route among many that tells is not lost among the rest. It
ends with 1 when something tells a route from those names:

- what is answered, in status, headers or body, or how often each
  answer comes, to GET and, asked a few times, to HEAD and OPTIONS:
  what answers those often stands before everything else of a site;
- how long an answer takes, when the difference is one that chance does
  not give and is more than a fifth of a millisecond (`--timing warn`
  where the way to the deployment is too uneven to hold a run to that).
  It says how small a difference would not have shown;
- the staff being kept out, or a route being served to whoever asks;
- a caller it was told of being sent to sign in where it should be
  answered: what that caller sends has run out, and nothing was checked
  as that caller;
- the staff no longer being answered once somebody else has asked: a
  cache between kept the other's answer.

It says, without failing, when a caller can tell that something is kept
there at all; when an answer says that a cache between may keep it; and
when something the site gives to whoever asks names a kept route: the
page at `/`, a script it loads or tells a browser to fetch ahead, a
script's map, `/robots.txt` or `/sitemap.xml`. What each caller sends
is read from the environment and never written out.

A page for a missing path may name the path that was asked for, as
Express's own does, or carry a tag made from its text. The check takes
the path out of an answer before comparing, asks for two made-up names
beside each route, and leaves out what differs between those two,
saying which it left out.

It does not see a difference in time below that fifth of a millisecond,
which whoever asks thousands of times may still measure, nor anything a
caller learns from what the check did not fetch.

## A wall

A site may have a part that only some callers are to know of: the
staff's routes, an operator's, a preview, the maps of its scripts. With
no wall, a stranger who asks for a route there is told that it exists
and needs a sign-in, and for a name that is not there that nothing is.
That is a list of what the site has, for the asking.

A wall stands before the site looks a route up. The site's own function
says whether the caller is let in. Whoever is not gets, for every path
of the part, what the site answers for a path it does not have, so that
a route that is there and one that is not are answered alike. Whoever
is let in goes on to the site, where its own permissions still decide.

```js
import { wall } from "site-paths";

const staff = wall({
  under: "/admin",                              // the path itself and everything below it, however it is spelled
  allow: (request) => isStaff(request),         // the site's own decision; only `true` lets a caller in
  missing: (request) => notFound(request),      // what the site answers for a path it does not have
});

export default {
  async fetch(request, env) {
    return (await staff(request)) ?? site(request, env);
  },
};
```

```js
// Express, and whatever else takes Node's kind of handler: `allow` and
// `missing` are given the server's request and response. After whatever
// says who is signed in, before the routes.
import finalhandler from "finalhandler"; // what Express answers a missing path with, when the site has no page of its own
import { walled } from "site-paths/node";

app.use(
  walled({
    under: "/admin",
    allow: (request) => request.user?.staff === true,
    missing: (request, response) => finalhandler(request, response)(),
  }),
);
```

```js
// Hono: the wall decides, and Hono's own answer for a missing path is given.
import { wall } from "site-paths";

const keep = wall({ under: "/admin", allow: (request) => isStaff(request) });
app.use(async (c, next) => ((await keep(c.req.raw)) ? c.notFound() : next()));
```

```js
// Next.js 16, in proxy.js: whoever is kept out is sent to a path the
// site does not have, and so gets Next's own page for one.
import { NextResponse } from "next/server";
import { wall } from "site-paths";

const keep = wall({ under: "/admin", allow: (request) => isStaff(request) });

export async function proxy(request) {
  return (await keep(request)) ? NextResponse.rewrite(new URL("/nothing-here", request.url)) : NextResponse.next();
}

export const config = { matcher: ["/admin", "/admin/:path*"] };
```

All three were tried on a small site of each kind, Express 5, Hono 4
and Next.js 16, with the check below: without the wall it fails, with
it it passes for a stranger and for a signed-in customer. On Express
and Hono nothing shows that a part is kept. On Next.js something does:
an answer that was sent elsewhere carries a header of Next's saying so
(`x-middleware-rewrite`), and the check warns of it. Which routes the
part has does not show.

- It needs no address, no key and no account, and depends on nothing
  elsewhere: it is decided in the site's own server.
- Only an answer of `true` lets a caller in. Anything else, an error, or
  no answer within three seconds, and the caller is kept out.
- `match` in place of `under` keeps what fits a pattern, tried on the
  path in its plain form: `match: /\.js\.map$/`.
- Leave `missing` out and a bare 404 is answered. Which routes the part
  has is kept all the same; that something is kept there may show, when
  the site's own page for a missing path looks otherwise.
- Put it before the site's router and after whatever says who is signed
  in. What it cannot keep is what the site sends every browser: a
  script that names a route has given it away.
- A path is read as the most forgiving server would read it, so that no
  other spelling of it goes round: escapes decoded, capitals as small
  letters, doubled slashes and dots resolved, and what follows a
  semicolon in a part left out (`/admin;v=1/users` is `/admin/users`).
- Where two walls cover a path, a caller is let in only by both, in
  whatever order they were given.
- The bare 404 says that no cache may keep it. An answer of your own
  should say so too (`cache-control: private, no-store`), and so should
  what the staff are answered: a cache between that keeps either gives
  it to whoever asks next.
- What it does not stand before: a request to change protocol, which
  Node gives to a websocket server and to no handler; and anything a
  platform serves before your server is asked.
- `missing` answers, and never hands the request on: a `missing` that
  calls the next handler lets the caller through to the routes.

With [the hand-off](#the-hand-off), the site's owner is told of a caller
who is kept out, without the caller being waited for. The part has to be
one of the site's paths at the address, as the path itself and as the
start of the paths below it. What is told is that somebody asked in the part, from
which address and with which browser name: not the path that was asked
for and not its query, since on a part of your own site they may hold
what is private. A caller who is let in is the site's, and nothing of
the request leaves. No more than 32 requests are on their way at once;
what is not sent is counted to `failed`:

```js
const paths = handoff({ host, key, visitor: "x-forwarded-for", walls: [{ under: "/admin", allow, missing }] });
```

## The hand-off

The hand-off needs two values, which the site's owner was given: the address to
hand over to, and the site's key for handing over. Keep both out of the
project's files: they belong in the environment the server runs in.

```js
// A server on the platform's own Request and Response: a Worker, a
// framework's middleware, Deno, Bun.
import { handoff } from "site-paths";

const paths = handoff({ host: env.PATHS_HOST, key: env.PATHS_KEY, visitor: "cf-connecting-ip" });

export default {
  async fetch(request, env) {
    return (await paths(request)) ?? site(request, env);
  },
};
```

```js
// A server on Node's own http, and the frameworks that take its kind of
// handler.
import { handed } from "site-paths/node";

app.use(handed({ host: process.env.PATHS_HOST, key: process.env.PATHS_KEY, behind: "x-forwarded-for" }));
```

A request for a path where nothing is answered elsewhere, which the
site itself answers as any path it does not have, is passed on without
being waited for, so that no delay says which paths those are. The
owner's check of the hand-off is passed on as any request is: nothing
here knows one, and the check asks afterwards, at the address, what was
told there. On a platform that ends a function when its answer has gone
out, give the hand-off the platform's way of letting work finish:
`paths(request, { waitUntil: (work) => context.waitUntil(work) })`.

What it does:

- It asks the address for the site's list of paths when the first
  request comes, and again every minute, away from any request. A path
  that is added or taken away is one here within that minute; nothing is
  put into the project again.
- A request for one of the paths is passed on with its method, path and
  query, the visitor's address and browser name, and what the visitor
  says of the copy of a file it holds. No cookie, no authorization and
  no body leave the site. Under the site's own address for a model, the
  key a request presents and its body go along.
- What comes back is the answer, unless it says that nothing is there or
  that something failed there: then the request is the site's to answer,
  as any path it does not have.
- When the address does not answer, the last list it gave is kept, and
  the site's own requests are answered as fast as ever. After an answer
  failed there, nothing is passed on for ten seconds: every request is
  the site's at once, so that none waits to find out again, and no wait
  says which paths are handed over. When no list was given yet, every
  request is the site's. Only the very first request waits, half a
  second at most, for the first list.

Put it after whatever writes headers onto every answer of the site, such
as the ones that tell a browser how to keep its visitor safe. On Node
the headers a handler before it has set stay on an answer that was
handed over; an answer that lacks what every other answer of the site
has can be told from them.

Who the visitor is has to be said, and a header is only as good as
whatever wrote it. `visitor` names the one header in which the platform
or the proxy before the server writes the visitor's address; the last
address in it is taken, since a proxy adds what it saw at the end and
anything before that is the client's own word. Name a header only when
it is written there whatever a client sent, and only where the server
can be reached no other way. On Node the address is the connection's
own unless `behind` names such a header. A request that names no
visitor is not passed on.

## License

Apache-2.0: see `LICENSE`.
