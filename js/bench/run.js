// Measures what the package takes of a request, so that a site is not
// made slower by it and a version is not slower than the one before.
//
//   node bench/run.js
//
// It measures the package it is beside, by what the package gives a
// site and by nothing inside it, so that a copy of this folder beside
// an earlier version measures that one (`../../bench/compare.js`).
//
// The site behind a wall does nothing here: the time is the package's
// own. Each case is run in batches of about ten milliseconds, and the
// quickest batch is the time: whatever else the machine does makes a
// batch slower and none quicker. It writes nanoseconds for one request.

import { Writable } from "node:stream";
import { handoff, wall } from "../src/handoff.js";
import { handed, walled } from "../src/node.js";

const BATCH = 10_000_000n;
const BATCHES = 20;

// What a browser sends with a request for a page.
const SENT = {
  host: "shop.example",
  connection: "keep-alive",
  "user-agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36",
  accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
  "accept-language": "en-GB,en;q=0.9",
  "accept-encoding": "gzip, deflate, br, zstd",
  referer: "https://shop.example/products",
  cookie: "session=4f1c0f0e2b7a4d6c9a1e5b3d8c7f6a50; seen=1",
  "sec-fetch-dest": "document",
  "sec-fetch-mode": "navigate",
  "sec-fetch-site": "same-origin",
  "x-forwarded-for": "203.0.113.7",
};

// The requests a wall under /admin is asked. Two are written to cost a
// wall the most that an address can: escapes from end to end, and as
// many segments as a path is read to, each a long one.
const ASKED = {
  "outside the part": "/products/42?page=2",
  "let in": "/admin/reports?page=2",
  "kept out": "/admin/reports?page=2",
  "outside, 8 KB of escapes": "/" + "%41".repeat(2700),
  "outside, 64 long segments": "/abcdefghijklmnopqrstuvwxyz012345".repeat(64),
};
const staff_only = (name) => name === "let in";

async function batch(once, times) {
  const start = process.hrtime.bigint();
  for (let at = 0; at < times; at++) await once();
  return process.hrtime.bigint() - start;
}

// Nanoseconds for one call, by the quickest of the batches.
async function measured(once) {
  let times = 1;
  while ((await batch(once, times)) < BATCH) times *= 2;
  let quickest = Infinity;
  for (let at = 0; at < BATCHES; at++) quickest = Math.min(quickest, Number(await batch(once, times)) / times);
  return Math.round(quickest);
}

// What a server on Node gives a handler to answer on, as far as a wall
// uses it. Whatever is written to it is let go.
class Answer extends Writable {
  statusCode = 200;
  headersSent = false;
  setHeader() {}
  writeHead() {
    this.headersSent = true;
    return this;
  }
  _write(_chunk, _encoding, written) {
    written();
  }
}

const cases = {};
// How often a request came to the site, which says that a case asked
// what its name says: only whoever is kept out does not come there.
let reached = 0;
const the_site = () => {
  reached += 1;
};

// The wall of the platform's own kind, as Hono, Next.js and a worker
// are given it. It answers nothing for a request that is the site's.
for (const [name, path] of Object.entries(ASKED)) {
  const keep = wall({ under: "/admin", allow: () => staff_only(name) });
  const request = new Request("https://shop.example" + path, { headers: SENT });
  cases[`wall: ${name}`] = async () => {
    if ((await keep(request)) === null) the_site();
  };
}

// The wall for a server on Node, as Express is given it.
for (const [name, path] of Object.entries(ASKED)) {
  const kept = walled({ under: "/admin", allow: () => staff_only(name) });
  const request = { method: "GET", url: path, headers: SENT, socket: { remoteAddress: "203.0.113.7" } };
  cases[`node wall: ${name}`] =
    name === "kept out"
      ? async () => {
          const response = new Answer();
          const answered = new Promise((done) => response.once("finish", done));
          await kept(request, response, the_site);
          await answered;
        }
      : () => kept(request, new Answer(), the_site);
}

// The hand-off, for a request that is the site's own. Its list is the
// one a site with the usual paths has, and nothing is asked anywhere.
const LIST = [
  { path: "/.env", match: "exact", model: false },
  { path: "/.git/", match: "prefix", model: false },
  { path: "/internal/ops/", match: "prefix", model: false },
  { path: "/llm/", match: "prefix", model: true },
];
const told = async () => new Response(JSON.stringify({ paths: LIST }), { headers: { "content-type": "application/json" } });
{
  const settings = { host: "https://paths.example", key: "k", fetch: told };
  const handle = handoff({ ...settings, visitor: "x-forwarded-for" });
  const request = new Request("https://shop.example" + ASKED["outside the part"], { headers: SENT });
  await handle(request);
  cases["hand-off: the site's own"] = async () => {
    if ((await handle(request)) === null) the_site();
  };

  const paths = handed({ ...settings, behind: "x-forwarded-for" });
  const asked = { method: "GET", url: ASKED["outside the part"], headers: SENT, socket: { remoteAddress: "203.0.113.7" } };
  await paths(asked, new Answer(), the_site);
  cases["node hand-off: the site's own"] = () => paths(asked, new Answer(), the_site);
}

const took = {};
for (const [name, once] of Object.entries(cases)) {
  reached = 0;
  took[name] = await measured(once);
  if (reached > 0 === name.endsWith("kept out")) throw new Error(`${name}: the request ${reached > 0 ? "came" : "did not come"} to the site`);
}
console.log(JSON.stringify({ runtime: `Node.js ${process.version}`, cases: took }));
