# The hand-off: alerts when someone probes

The [wall](../js#the-wall) keeps a caller out. The hand-off tells you
that one came. It can also pass a few paths of your choosing, ones
nothing legitimate asks for such as `/.env`, to be answered elsewhere.
Every other request stays with your site, untouched.

It is part of the JavaScript package only, and it needs an account at
Toller's hosted service. An account gives a site two values: an address
and a key. Keep both in your server's environment, not in the project's
files. Toller is not open to everybody yet:
[open an issue](https://github.com/webodik/toller-web/issues) to ask.

- [Set it up](#set-it-up)
- [What leaves your server](#what-leaves-your-server)
- [How it behaves](#how-it-behaves)
- [Who the visitor is](#who-the-visitor-is)
- [Options](#options)

## Set it up

On `Request` and `Response` (a Worker, a framework's middleware):

```js
import { handoff } from "site-paths";

let paths;

export default {
  async fetch(request, env, context) {
    // The address and key arrive with the first request, so the
    // hand-off is created once, then.
    paths ??= handoff({
      host: env.PATHS_HOST,
      key: env.PATHS_KEY,
      visitor: "cf-connecting-ip",
      walls: [{ under: "/admin", allow, missing }],
    });
    const answer = await paths(request, { waitUntil: (work) => context.waitUntil(work) });
    return answer ?? site(request, env);
  },
};
```

On Node's `http`, and frameworks that take its kind of handler:

```js
import { handed } from "site-paths/node";

app.use(
  handed({
    host: process.env.PATHS_HOST,
    key: process.env.PATHS_KEY,
    behind: "x-forwarded-for",
    walls: [{ under: "/admin", allow, missing }],
  }),
);
```

**Where to put it.** After whatever adds headers to every answer of
your site, such as security headers. An answer that lacks what every
other answer has can be told apart.

**Walls.** A wall in `walls` is the same wall as in the
[README](../js#the-wall). For you to be told about it, the part it
keeps must be one of your site's listed paths at Toller.

**Walls for single records.** A record wall keeps less than the prefix
its records live under: the list at `/orders/` is under that prefix
too. So the wall says where it reports, with `told`:

```js
walls: [{ match: /^\/orders\/[^/]+$/, allow, missing, told: "/orders/" }],
```

That listed path then belongs to the wall alone. Anything else asked
under it is your site's, and nothing about it leaves your server.
Without `told`, a listed path is treated as one nothing legitimate asks
for, and whatever is asked under it is passed on, query included.

## What leaves your server

| Request | What is sent |
| --- | --- |
| A caller the wall kept out | That someone asked in that part, their address and browser name. **Not** the path or the query, which may hold something private |
| A request for one of your listed paths | Method, path, query, the visitor's address and browser name, and cache validators. No cookie, no authorization, no body. One exception: if you listed an address of your own for an AI model endpoint, the key and body a request sends there go along |
| Every other request, and a caller the wall lets in | Nothing |
| A caller whose wall rule failed, answered by your `undecided` | Nothing. A customer whose database was down is not an intruder |

Nothing in this package's code, and nothing it sends or answers, names
the service. A site that uses it says so nowhere.

## How it behaves

- **The list of paths** is fetched on the first request and again every
  minute, in the background. A path you add or remove takes effect
  within that minute.
- **A passed-on request waits three seconds at most.** What comes back
  is the answer, unless it says "not found" or that something failed.
  Then your site answers, as for any path it does not have.
- **A listed path your site answers itself** is reported without
  waiting, so no delay reveals which paths are listed. On a platform
  that stops a function once its answer is sent, pass the platform's
  way of letting work finish, as the first example does with
  `waitUntil`.
- **If the service is unreachable,** the last list is kept and your
  site's own requests are as fast as ever. After a failure nothing is
  passed on for ten seconds, so no request waits to find out again.
  Before the first list arrives, every request is your site's. Only the
  very first request waits, half a second at most.
- **At most 32 reports are in flight at once.** Anything not sent is
  counted to `failed`, a function you can give for your own log.

## Who the visitor is

A header is only as trustworthy as whatever wrote it. `visitor` names
the one header in which your platform, or the proxy in front of your
server, writes the visitor's address. The **last** address in it is
used, because a proxy appends what it saw and anything before that is
the client's own claim.

Name a header only if it is written there whatever the client sent,
and only if your server cannot be reached any other way.

On Node the address is the connection's own, unless `behind` names such
a header. A request with no known visitor is not passed on.

## Options

| Option | |
| --- | --- |
| `host`, `key` | The address and key your site was given |
| `visitor` (`behind` on Node) | The header that names the visitor's address |
| `walls` | The private parts, each as a wall takes it |
| `every` | Milliseconds between refreshes of the list. Default `60000` |
| `patience` | Milliseconds a passed-on request waits. Default `3000` |
| `rest` | Milliseconds after a failure during which nothing is passed on. Default `10000` |
| `failed` | Called with what went wrong, for your log. Nothing a visitor sees says so |
