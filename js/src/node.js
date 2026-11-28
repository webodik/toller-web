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
// The answer it gives back says only that the site's own function is to
// answer.
const BY_THE_SITE = Symbol("the site's own answer for a path it does not have");
function of_the_server(one) {
  const failed = one.failed ?? written;
  return {
    under: one.under,
    match: one.match,
    patience: one.patience,
    failed,
    allow: (_asked, told) => one.allow(told.node.request, told.node.response),
    missing: one.missing
      ? (_asked, told) => {
          told.node.missing = one.missing;
          told.node.failed = failed;
          return BY_THE_SITE;
        }
      : undefined,
  };
}

// What the server was asked for, whole: a framework that mounts a
// handler on a path, as Express does, gives it only the rest in `url`
// and keeps the whole in `originalUrl`.
function whole(request) {
  return request.originalUrl ?? request.url ?? "/";
}

// The request as the platform's own kind, without its body.
function asked_of(request) {
  const headers = new Headers();
  for (const [name, value] of Object.entries(request.headers)) {
    if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(", ") : value);
  }
  return new Request(new URL(whole(request), "http://site.invalid"), { method: request.method ?? "GET", headers });
}

// The path as it was written, for a wall to read beside the request's
// address: making that address resolves the path's dots, and a router
// on Node may find a route by the path as written.
function as_written(request) {
  const asked = whole(request);
  return asked.startsWith("/") ? asked.split("?")[0] : undefined;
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

// A bare answer that nothing is there, for a request that could not be
// judged where a wall stands: whoever is not known to be let in is kept
// out.
function nothing_there(response) {
  response.statusCode = 404;
  response.setHeader("content-type", "text/plain; charset=utf-8");
  response.setHeader("cache-control", KEPT_BY_NO_CACHE);
  response.end("Not Found\n");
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
    const told = { body: () => Readable.toWeb(request), path: as_written(request), node: { request, response } };
    let answer = null;
    try {
      if (!behind) told.address = request.socket.remoteAddress?.replace(/^::ffff:/, "");
      answer = await handle(asked_of(request), told);
    } catch {
      // The hand-off never stands between a visitor and the site. A
      // wall does: a request that cannot be read is let through to a
      // site that has no wall, and to no site that has one.
      if (walls.length > 0) return nothing_there(response);
      answer = null;
    }
    if (answer === null) return next();
    if (answer === BY_THE_SITE) return by_the_site(told, request, response);
    write(answer, request, response);
  };
}

// Has the site's own function answer that nothing is there. Should it
// fail before it has answered, at once or later, a bare answer says so,
// and what went wrong is told.
async function by_the_site(told, request, response) {
  uncached(response);
  try {
    await told.node.missing(request, response);
  } catch (error) {
    try {
      told.node.failed(error);
    } catch {}
    if (!response.headersSent) nothing_there(response);
  }
}

export function walled(settings) {
  const keep = wall(of_the_server(settings));
  return async function kept(request, response, next) {
    const told = { path: as_written(request), node: { request, response } };
    let answer;
    try {
      answer = await keep(asked_of(request), told);
    } catch {
      return nothing_there(response);
    }
    if (answer === null) return next();
    if (answer === BY_THE_SITE) return by_the_site(told, request, response);
    write(answer, request, response);
  };
}
