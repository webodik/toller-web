// The hand-off for a server written on Node's own `http`, and for the
// frameworks that take its kind of handler (`(request, response, next)`).
//
//   import { createServer } from "node:http";
//   import { handed } from "site-paths/node";
//
//   const paths = handed({ host: process.env.PATHS_HOST, key: process.env.PATHS_KEY });
//   createServer((request, response) => paths(request, response, () => site(request, response)));
//
// The visitor's address is the connection's. Where a proxy stands before
// the server, `behind` names the header in which that proxy writes the
// visitor's address, such as `behind: "x-forwarded-for"`. Say so only
// where the server can be reached through that proxy alone, and name
// only a header the proxy writes itself whatever a client sent.
//
// A request that is the site's to answer is not touched: its body is
// read by nobody before `next` is called.
//
// A wall keeps part of the site from whoever the site does not let in.
// Here its `allow` is given the server's own request and response, so
// that it reads what the site's sign-in left on them, and its `missing`,
// where there is one, answers on the response as the site answers a
// path it does not have:
//
//   handed({ ..., walls: [{ under: "/admin", allow: (request) => request.user?.staff === true, missing: notFound }] })
//
// `walled` is a wall with no hand-off behind it, for a site that has
// been given no address: nobody is told of a caller who is kept out.

import { Readable } from "node:stream";
import { handoff, wall } from "./handoff.js";
import { KEPT_BY_NO_CACHE, written } from "./shared.js";

// Headers of an answer that belong to the connection it came on, or say
// how it was packed on the way here.
const OF_THE_WAY = ["connection", "keep-alive", "transfer-encoding", "content-encoding", "content-length"];

// A wall whose decision and whose answer are the server's own kind:
// each is called with the request and response that `told.node` holds.
// The answer it gives back says only who is to answer: the site's own
// function, or this file with a bare answer, which is written on the
// server's response as it is and is made into nothing of the
// platform's on the way.
const BY_THE_SITE = Symbol("the site's own answer for a path it does not have");
const UNDECIDED_BY_THE_SITE = Symbol("the site's own answer for a decision that could not be had");
const BARE = Symbol("a bare answer that nothing is there");
function of_the_server(one) {
  const failed = one.failed ?? written;
  return {
    under: one.under,
    match: one.match,
    told: one.told,
    patience: one.patience,
    failed,
    allow: (_asked, told) => one.allow(told.node.request, told.node.response),
    // What is no function is the wall's to refuse.
    undecided:
      typeof one.undecided === "function"
        ? (_asked, told) => {
            told.node.undecided = one.undecided;
            told.node.failed = failed;
            return UNDECIDED_BY_THE_SITE;
          }
        : one.undecided,
    missing: one.missing
      ? (_asked, told) => {
          told.node.missing = one.missing;
          told.node.failed = failed;
          return BY_THE_SITE;
        }
      : () => BARE,
  };
}

// What the server was asked for, whole: a framework that mounts a
// handler on a path, as Express does, gives it only the rest in `url`
// and keeps the whole in `originalUrl`.
function whole(request) {
  return request.originalUrl ?? request.url ?? "/";
}

// What a request of the platform's own kind cannot be asked with. A
// request that is asked so cannot be passed on, and is not judged.
const NOT_THE_PLATFORMS = ["CONNECT", "TRACE", "TRACK"];

// What the server was asked for: the path as it was written, and the
// address a request of the platform's kind would have for it.
//
// A router on Node may find a route by the path as written, and making
// an address resolves a path's dots, so a wall reads both. A server may
// be asked with the whole address, as a proxy is, and a router finds
// the route by the path in it all the same: the path is then what
// follows the name of the host. What is no address, as the `*` of
// OPTIONS, has no path as it was written.
//
// The address is made of that path and of nothing that stood before
// it. Whatever a request names where a host stands, a doubled slash at
// the start of a path among it, and a name and a password before a
// host, is no part of what the site is asked for.
function sent(request) {
  const asked = whole(request);
  const ends = asked.indexOf("?");
  const before = ends < 0 ? asked : asked.slice(0, ends);
  let path;
  if (before.startsWith("/")) {
    path = before;
  } else {
    const names = before.indexOf("://");
    if (names >= 0) {
      const begins = before.indexOf("/", names + 3);
      path = begins < 0 ? "/" : before.slice(begins);
    }
  }
  const address = new URL("http://site.invalid" + (path ?? "/" + before) + (ends < 0 ? "" : asked.slice(ends))).href;
  return { path, address };
}

// The request as the hand-off and a wall read one of the platform's own
// kind: its address, its method, and its headers by name. It is no
// `Request` of the platform's: making one for every request of a site
// takes several times what everything else here does, and nearly every
// request is the site's own, of which the address alone is read.
function asked_of(request, address) {
  const method = request.method ?? "GET";
  if (NOT_THE_PLATFORMS.includes(method.toUpperCase())) throw new TypeError(`a request cannot be passed on with ${method}`);
  const headers = request.headers;
  return {
    url: address,
    method,
    headers: {
      get(name) {
        const value = headers[name.toLowerCase()];
        if (value === undefined) return null;
        return Array.isArray(value) ? value.join(", ") : value;
      },
    },
    body: null,
  };
}

// Writes an answer of the platform's kind on the server's response.
function write(answer, request, response) {
  response.statusCode = answer.status;
  for (const [name, value] of answer.headers) {
    if (!OF_THE_WAY.includes(name)) response.setHeader(name, value);
  }
  if (answer.body === null || request.method === "HEAD") return response.end();
  Readable.fromWeb(answer.body).pipe(response);
}

// A bare answer that nothing is there, for a caller a wall keeps out
// where the site has no page of its own for that, and for a request
// that could not be judged where a wall stands: whoever is not known to
// be let in is kept out. It says how long it is, also where the head
// alone was asked for, of which the server sends no more.
const NOTHING_THERE = "Not Found\n";
function nothing_there(request, response) {
  response.statusCode = 404;
  response.setHeader("content-type", "text/plain; charset=utf-8");
  response.setHeader("content-length", Buffer.byteLength(NOTHING_THERE));
  response.setHeader("cache-control", KEPT_BY_NO_CACHE);
  if (request.method === "HEAD") response.end();
  else response.end(NOTHING_THERE);
}

// Has an answer that the site's own function writes say that no cache
// between may keep it, whatever the function says of caches: said
// before the function runs, and again as the answer's headers are
// written, without what is said of caches there.
function uncached(response) {
  const write_head = response.writeHead;
  response.setHeader("cache-control", KEPT_BY_NO_CACHE);
  response.writeHead = function (status, ...more) {
    const said = more.at(-1);
    if (Array.isArray(said)) {
      // Names and values in turn, or pairs of them.
      const pairs = Array.isArray(said[0]) ? said : said.flatMap((name, at) => (at % 2 === 0 ? [[name, said[at + 1]]] : []));
      more[more.length - 1] = pairs.filter(([name]) => String(name).toLowerCase() !== "cache-control");
    } else if (said && typeof said === "object") {
      more[more.length - 1] = Object.fromEntries(Object.entries(said).filter(([name]) => name.toLowerCase() !== "cache-control"));
    }
    this.setHeader("cache-control", KEPT_BY_NO_CACHE);
    return write_head.call(this, status, ...more);
  };
}

export function handed({ behind, walls = [], ...settings }) {
  const handle = handoff({ ...settings, visitor: behind, walls: walls.map(of_the_server) });
  return async function paths(request, response, next) {
    const told = { body: () => Readable.toWeb(request), node: { request, response } };
    let answer = null;
    try {
      const { path, address } = sent(request);
      told.path = path;
      if (!behind) told.address = request.socket.remoteAddress?.replace(/^::ffff:/, "");
      answer = await handle(asked_of(request, address), told);
    } catch {
      // The hand-off never stands between a visitor and the site. A
      // wall does: a request that cannot be read is let through to a
      // site that has no wall, and to no site that has one.
      if (walls.length > 0) return nothing_there(request, response);
      answer = null;
    }
    if (answer === null) return next();
    if (answer === UNDECIDED_BY_THE_SITE) return by_the_site(told.node.undecided, told, request, response);
    if (answer === BY_THE_SITE) return by_the_site(told.node.missing, told, request, response);
    if (answer === BARE) return nothing_there(request, response);
    write(answer, request, response);
  };
}

// Has the site's own function answer: that nothing is there, or that a
// decision could not be had. Should it fail before it has answered, at
// once or later, a bare answer says that nothing is there, and what
// went wrong is told.
async function by_the_site(answers, told, request, response) {
  uncached(response);
  try {
    await answers(request, response);
  } catch (error) {
    try {
      told.node.failed(error);
    } catch {}
    if (!response.headersSent) nothing_there(request, response);
  }
}

export function walled(settings) {
  const keep = wall(of_the_server(settings));
  return async function kept(request, response, next) {
    const told = { node: { request, response } };
    let answer;
    try {
      const { path, address } = sent(request);
      told.path = path;
      answer = await keep(asked_of(request, address), told);
    } catch {
      return nothing_there(request, response);
    }
    if (answer === null) return next();
    if (answer === UNDECIDED_BY_THE_SITE) return by_the_site(told.node.undecided, told, request, response);
    if (answer === BY_THE_SITE) return by_the_site(told.node.missing, told, request, response);
    nothing_there(request, response);
  };
}
