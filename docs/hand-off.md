# The hand-off

The [wall](../README.md#the-wall) keeps a caller out. The hand-off
tells the site's owner that one came, and hands a few chosen paths of
the site over to be answered elsewhere. Every other request is the
site's, and is not touched.

It needs an account at Toller, a hosted service. An account gives a
site two values, an address and a key. Keep both in the environment the
server runs in, and out of the project's files. Toller is not open to
everybody yet: to ask for an account,
[open an issue](https://github.com/webodik/toller-web/issues).

## Putting it in

```js
// On Request and Response: a Worker, a framework's middleware.
import { handoff } from "site-paths";

let paths;

export default {
  async fetch(request, env, context) {
    // The address and the key are given with the first request, and
    // the hand-off is made once.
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

```js
// On Node's own http, and the frameworks that take its kind of handler.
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

Put it after whatever writes headers onto every answer of your site,
such as the ones that tell a browser how to keep its visitor safe: an
answer that lacks what every other answer has can be told from them.

A wall given in `walls` is the same wall as in the README. The part it
keeps has to be one of the site's paths at Toller, as the path itself
and as the start of the paths below it, for the owner to be told.

A wall before single records keeps less than the start they lie under:
the list at `/orders/` is under that start too, and so is a page of it
with its query. Such a wall says where it is told, and that path of
your site at Toller is then the wall's alone. What is asked under it
and the wall does not keep is your site's, and nothing of it leaves:

```js
walls: [{ match: /^\/orders\/[^/]+$/, allow, missing, told: "/orders/" }],
```

Without `told`, a path of your site at Toller is one that nothing
legitimate asks for, and whatever is asked under it is passed on, with
its query.

## What leaves your server

- **For a caller a wall kept out:** that somebody asked in the part,
  from which address and with which browser name. Not the path that was
  asked for and not its query, which on your own site may hold what is
  private.
- **For a request for one of the site's listed paths:** its method,
  path and query, the visitor's address and browser name, and what the
  visitor says of the copy of a file it holds. No cookie, no
  authorization and no body. One exception: where the site has listed
  an address of its own for a model, the key a request presents there
  and its body go along.
- **For every other request, and for a caller a wall lets in:** nothing.
- **For a caller of whom a wall's decision could not be had,** where
  the wall has an answer of yours for that (`undecided`): nothing. A
  customer whose store failed is no stranger.

Nothing in this package's code, and nothing it sends or answers, names
the service: a site that uses it says so nowhere.

## How it behaves

- It asks the address for the site's list of paths when the first
  request comes, and again every minute, away from any request. A path
  that is added or taken away is one here within that minute.
- A request that is passed on waits three seconds at most. What comes
  back is the answer, unless it says that nothing is there or that
  something failed: then the request is your site's to answer, as any
  path it does not have.
- A request for a listed path that your site answers itself is passed
  on without being waited for, so that no delay says which paths are
  listed. On a platform that ends a function once its answer is out,
  give it the platform's way of letting work finish, as the first
  example does with `waitUntil`.
- When the address does not answer, the last list is kept and your
  site's own requests are as fast as ever. After a failure nothing is
  passed on for ten seconds: every request is the site's at once, so
  that none waits to find out again. When no list was given yet, every
  request is the site's. Only the very first request waits, half a
  second at most, for the first list.
- No more than 32 requests are on their way at once without being
  waited for. What is not sent is counted to `failed`, a function you
  may give for your own log.

## Who the visitor is

A header is only as good as whatever wrote it. `visitor` names the one
header in which your platform or the proxy before your server writes
the visitor's address. The last address in it is taken, since a proxy
adds what it saw at the end and anything before that is the client's
own word. Name a header only when it is written there whatever a client
sent, and only where the server can be reached no other way.

On Node the address is the connection's own unless `behind` names such
a header. A request that names no visitor is not passed on.

## Options

| Option | |
| --- | --- |
| `host`, `key` | The address and the key the site was given |
| `visitor` (`behind` on Node) | The header that names the visitor's address |
| `walls` | Parts of the site that are kept, each as a wall takes it |
| `every` | Milliseconds after which the list is asked for again. 60000 unless said |
| `patience` | Milliseconds a request waits for an answer there. 3000 unless said |
| `rest` | Milliseconds after a failure in which nothing is passed on. 10000 unless said |
| `failed` | Told of what went wrong, for your log. Nothing a visitor is sent says so |
