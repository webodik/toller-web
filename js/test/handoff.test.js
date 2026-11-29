import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { handoff, plain, wall } from "../src/handoff.js";
import { LIST, elsewhere } from "./elsewhere.js";

const KEY = "the-site's-key-for-handing-over";
const from = (address) => ({ address });
const get = (path, headers = {}) => new Request(`https://www.shop.internal${path}`, { headers });

test("a request for one of the site's paths is answered from the address, and any other is the site's", async (t) => {
  const there = await elsewhere(LIST, {
    "/.env": { status: 200, body: "APP_ENV=production\n" },
    "/.git/config": { status: 200, body: "[core]\n" },
  });
  t.after(there.close);
  const handle = handoff({ host: there.host, key: KEY });

  const file = await handle(get("/.env"), from("203.0.113.7"));
  assert.equal(file.status, 200);
  assert.equal(await file.text(), "APP_ENV=production\n");
  // However it is spelled: a path is compared in its plain form, and is
  // passed on as the visitor wrote it.
  for (const spelled of ["/.ENV", "/%2Eenv", "//.env", "/x/../.env", "/.git//config"]) {
    const answer = await handle(get(spelled), from("203.0.113.7"));
    assert.equal(answer?.status, 200, spelled);
    await answer.text();
  }
  assert.equal(there.came.at(-1).url, "/.git//config");
  // Everything else is the site's, and nothing of it leaves the site.
  const asked = there.came.length;
  for (const own of ["/", "/products?page=2", "/.environment", "/git/", "/internal/opsx"]) {
    assert.equal(await handle(get(own), from("203.0.113.7")), null, own);
  }
  assert.equal(there.came.length, asked);
});

test("the address may be written with slashes at its end, and is read in the time its length takes", async (t) => {
  const there = await elsewhere(LIST, { "/.env": { status: 200, body: "APP_ENV=production\n" } });
  t.after(there.close);
  const handle = handoff({ host: `${there.host}//`, key: KEY });
  const file = await handle(get("/.env"), from("203.0.113.7"));
  assert.equal(file?.status, 200);
  await file.text();
  assert.equal(there.came.at(-1).url, "/.env");
  // A long run of slashes that is not at the end costs a regular
  // expression which looks for them at the end the square of its
  // length: a hundred thousand of them took seconds.
  const began = performance.now();
  handoff({ host: `https://paths.site.invalid${"/".repeat(100_000)}x`, key: KEY });
  const took = performance.now() - began;
  assert.ok(took < 1000, `the address took ${took.toFixed(0)} ms to read`);
});

test("of a request that is passed on, only what says who asks and what for leaves the site", async (t) => {
  const there = await elsewhere(LIST, {
    "/.env": { status: 200, body: "x" },
    "/llm/v1/models": { status: 200, body: "{}" },
  });
  t.after(there.close);
  const handle = handoff({ host: there.host, key: KEY, visitor: "x-forwarded-for" });
  const visitor = {
    cookie: "session=of-the-site",
    authorization: "Bearer of-a-real-sign-in",
    "user-agent": "curl/8.20.0",
    "if-none-match": '"abc"',
    range: "bytes=0-9",
    // What the client wrote itself, and after it what the proxy saw.
    "x-forwarded-for": "192.0.2.66, 198.51.100.4",
    "cf-connecting-ip": "192.0.2.66",
    "x-real-ip": "192.0.2.66",
  };
  await (await handle(get("/.env?x=1", visitor))).text();
  const sent = there.came.at(-1);
  assert.equal(sent.url, "/.env?x=1");
  assert.equal(sent.headers["x-site-key"], KEY);
  // The address the proxy in front added, in the one header the owner
  // named: no other header and nothing a client wrote before it.
  assert.equal(sent.headers["x-client-address"], "198.51.100.4");
  assert.equal(sent.headers["user-agent"], "curl/8.20.0");
  assert.equal(sent.headers["if-none-match"], '"abc"');
  assert.equal(sent.headers.range, "bytes=0-9");
  assert.equal(sent.headers.cookie, undefined);
  assert.equal(sent.headers.authorization, undefined);

  // At the site's own address for a model, the key a request presents
  // and its body go along: nothing of the site asks for anything there.
  const use = new Request("https://www.shop.internal/llm/v1/chat/completions", {
    method: "POST",
    headers: { ...visitor, authorization: "Bearer sk-from-a-lure-file", "content-type": "application/json" },
    body: '{"model":"m","messages":[]}',
  });
  const answer = await handle(use, from("203.0.113.7"));
  await answer.text();
  const used = there.came.at(-1);
  assert.equal(used.method, "POST");
  assert.equal(used.headers.authorization, "Bearer sk-from-a-lure-file");
  assert.equal(used.headers["content-type"], "application/json");
  assert.equal(used.body, '{"model":"m","messages":[]}');
  assert.equal(used.headers.cookie, undefined);
});

test("what is not there, and what failed there, is the site's to answer, and anything else is the answer", async (t) => {
  const answers = {};
  for (const status of [200, 202, 206, 304, 401, 416, 429, 404, 500, 503]) {
    answers[`/internal/ops/${status}`] = { status, headers: { "retry-after": "20" } };
  }
  const there = await elsewhere(LIST, answers);
  t.after(there.close);
  // With no rest after a failure, so that each status is asked for.
  const handle = handoff({ host: there.host, key: KEY, rest: 0 });
  for (const status of [200, 202, 206, 304, 401, 416, 429]) {
    const answer = await handle(get(`/internal/ops/${status}`), from("203.0.113.7"));
    assert.equal(answer?.status, status);
    assert.equal(answer.headers.get("retry-after"), "20");
    await answer.body?.cancel();
  }
  for (const status of [404, 500, 503]) {
    const reached = there.came.length;
    assert.equal(await handle(get(`/internal/ops/${status}`), from("203.0.113.7")), null, String(status));
    assert.equal(there.came.length, reached + 1, String(status));
  }
  // A request that names no visitor is passed nowhere, whatever
  // headers it brings: no header was named as the proxy's.
  assert.equal(await handle(get("/.env", { "x-forwarded-for": "198.51.100.4", "x-real-ip": "198.51.100.4" })), null);
});

test("the list is asked for again away from any request, and the last one is kept while the address is down", async (t) => {
  const there = await elsewhere([LIST[0]], { "/.env": { status: 200 }, "/backup.sql": { status: 200 } });
  t.after(there.close);
  const failures = [];
  const handle = handoff({ host: there.host, key: KEY, every: 30, rest: 0, failed: (error) => failures.push(error) });
  const asks = async (path) => (await handle(get(path), from("203.0.113.7")))?.status ?? null;

  assert.equal(await asks("/.env"), 200);
  assert.equal(await asks("/backup.sql"), null);
  assert.equal(there.state.lists, 1);
  // A path is added where the list is kept. Within the time the list
  // is asked for again, and nothing was put into the site for it.
  there.state.paths = [LIST[0], { path: "/backup.sql", match: "exact", model: false, trail: false }];
  await new Promise((later) => setTimeout(later, 40));
  await asks("/");
  await new Promise((later) => setTimeout(later, 40));
  assert.equal(await asks("/backup.sql"), 200);
  // The address stops answering. The list that was there stays, the
  // site's own requests are answered as fast as ever, and the owner's
  // log hears of it.
  there.state.down = true;
  await new Promise((later) => setTimeout(later, 40));
  await asks("/");
  await new Promise((later) => setTimeout(later, 40));
  assert.equal(await asks("/products"), null);
  assert.equal(await asks("/backup.sql"), null, "what failed there is the site's to answer");
  assert.ok(failures.length >= 1);
  there.state.down = false;
  await new Promise((later) => setTimeout(later, 40));
  await asks("/");
  await new Promise((later) => setTimeout(later, 40));
  assert.equal(await asks("/backup.sql"), 200);
});

test("after an answer failed, nothing is passed on for a while, and no request waits to find that out", async (t) => {
  const there = await elsewhere(LIST, { "/.env": { status: 200 }, "/.git/config": { status: 200 } });
  t.after(there.close);
  const handle = handoff({ host: there.host, key: KEY, rest: 150 });
  const asks = async (path) => (await handle(get(path), from("203.0.113.7")))?.status ?? null;
  assert.equal(await asks("/.env"), 200);
  // The address fails once. The requests that follow are the site's at
  // once, for the paths too, and none of them reaches the address.
  there.state.down = true;
  assert.equal(await asks("/.env"), null);
  there.state.down = false;
  const reached = there.came.length;
  const begun = Date.now();
  for (const path of ["/.env", "/.git/config", "/"]) assert.equal(await asks(path), null, path);
  assert.ok(Date.now() - begun < 50, `${Date.now() - begun} ms`);
  assert.equal(there.came.length, reached);
  // After the rest it is asked again.
  await new Promise((later) => setTimeout(later, 170));
  assert.equal(await asks("/.env"), 200);
});

test("where no list was ever given, every request is the site's, and only the first waits a moment for one", async (t) => {
  // An address that takes a connection and never answers.
  const silent = createServer(() => {});
  await new Promise((listening) => silent.listen(0, "127.0.0.1", listening));
  t.after(() => {
    silent.closeAllConnections();
    silent.close();
  });
  const handle = handoff({ host: `http://127.0.0.1:${silent.address().port}`, key: KEY, patience: 200 });
  const timed = async (path) => {
    const begun = Date.now();
    assert.equal(await handle(get(path), from("203.0.113.7")), null);
    return Date.now() - begun;
  };
  const first = await timed("/.env");
  assert.ok(first >= 150 && first < 1000, `${first} ms`);
  for (const path of ["/", "/.env", "/products"]) {
    const took = await timed(path);
    assert.ok(took < 100, `${path}: ${took} ms`);
  }
  assert.throws(() => handoff({ host: "", key: KEY }), TypeError);
});

test("a path is compared as the most forgiving server would read it", () => {
  assert.equal(plain("/a/./b/../c"), "/a/c");
  assert.equal(plain("/A%2fB"), "/a/b");
  assert.equal(plain("\\.git\\HEAD"), "/.git/head");
  assert.equal(plain("/.git/"), "/.git/");
  assert.equal(plain("/"), "/");
});

// The list of a site that has one path where a file is answered and
// others where nothing is.
const QUIET = [
  { path: "/.env", match: "exact", model: false, trail: false, answers: true },
  { path: "/backup.zip", match: "exact", model: false, trail: false, answers: false },
  { path: "/api/v1/admin", match: "exact", model: false, trail: false, answers: false },
  { path: "/api/v1/admin/", match: "prefix", model: false, trail: false, answers: false },
];

test("a request for a path where nothing is answered is passed on and not waited for", async (t) => {
  const there = await elsewhere(QUIET, { "/.env": { status: 200, body: "x" } });
  t.after(there.close);
  const handle = handoff({ host: there.host, key: KEY });
  await (await handle(get("/.env"), from("203.0.113.7"))).text();
  // The address is slow from here on. The site answers its own path at
  // once all the same, as it answers any path it does not have.
  there.state.slow = 300;
  const sent = [];
  const began = performance.now();
  const answer = await handle(get("/backup.zip"), { address: "203.0.113.7", waitUntil: (going) => sent.push(going) });
  assert.equal(answer, null);
  assert.ok(performance.now() - began < 150, "the site was kept waiting");
  // It was passed on, so the owner is told, and the platform was given
  // what is still going so that it is not cut off.
  assert.equal(sent.length, 1);
  await sent[0];
  assert.equal(there.came.at(-1).url, "/backup.zip");
  assert.equal(there.came.at(-1).headers["x-client-address"], "203.0.113.7");
  // A path where something is answered is waited for, as before.
  const file = await handle(get("/.env"), from("203.0.113.7"));
  assert.equal(await file.text(), "x");
});

test("a request of an owner's check is passed on as any other is, and nothing it carries is waited for", async (t) => {
  const there = await elsewhere(QUIET, { "/backup.zip": { status: 200, body: "never the answer" } });
  t.after(there.close);
  const handle = handoff({ host: there.host, key: KEY, walls: [{ under: "/api/v1/admin", allow: () => false }] });
  await handle(get("/"), from("203.0.113.7"));
  // The address is slow, and the site answers at once whatever word a
  // request carries: whoever read this package can ask for no delay
  // that would say which paths are handed over.
  there.state.slow = 300;
  const sent = [];
  const told = { address: "203.0.113.7", waitUntil: (going) => sent.push(going) };
  for (const word of ["a-word", "0123456789abcdef0123456789abcdef", ""]) {
    const began = performance.now();
    assert.equal(await handle(get(`/backup.zip?check=${word}`), told), null, word);
    assert.ok(performance.now() - began < 150, `waited for the word "${word}"`);
  }
  // Each was passed on with its word, so that the address knows the
  // owner's own check for one and keeps what it was told.
  await Promise.all(sent);
  assert.deepEqual(there.came.map((one) => one.url), ["/backup.zip?check=a-word", "/backup.zip?check=0123456789abcdef0123456789abcdef", "/backup.zip?check="]);
  // At a wall the word goes along with the part, and nothing else of
  // what was asked.
  there.state.slow = 0;
  const kept_out = await handle(get("/api/v1/admin/customers/7?check=a-word&reset=a-private-word"), told);
  assert.equal(kept_out.status, 404);
  await Promise.all(sent);
  assert.equal(there.came.at(-1).url, "/api/v1/admin/?check=a-word");
});

test("a pattern with a capital letter keeps what it names: it is tried in either case, as a path is read", async () => {
  // A path is read in small letters, so a pattern that is tried as it
  // is written fits nothing where it has a capital, and keeps nothing.
  for (const [match, path] of [
    [/^\/Orders\/[^/]+$/, "/Orders/17"],
    [/^\/Orders\/[^/]+$/, "/orders/17"],
    [/^\/invoices\/INV-[A-Z]{2}\d+$/, "/invoices/INV-AB12"],
  ]) {
    const keep = wall({ match, allow: () => false });
    assert.equal((await keep(get(path)))?.status, 404, `${match} at ${path}`);
    assert.equal(await keep(get("/about")), null);
  }
});

test("a path of the list that a wall is told at is the wall's alone: what else is asked under it is the site's, and nothing of it leaves", async (t) => {
  // The site's list has the start that single orders lie under, so
  // that the owner is told of a caller the wall keeps out. The list of
  // one's own orders lies under it as well, where a site writes it with
  // a slash.
  const there = await elsewhere([{ path: "/orders/", match: "prefix", answers: false }]);
  t.after(there.close);
  const owners = { 17: "session=of-alice" };
  const may_read = (request) => {
    const owner = owners[new URL(request.url).pathname.match(/^\/orders\/(\d+)$/)?.[1]];
    return owner !== undefined && owner === request.headers.get("cookie");
  };
  const sent = [];
  const told = { address: "203.0.113.7", waitUntil: (going) => sent.push(going) };
  const handle = handoff({ host: there.host, key: KEY, walls: [{ match: /^\/orders\/[^/]+$/, allow: may_read, told: "/orders/" }] });
  await handle(get("/"), told);
  // The list, a page of it, and other things under the start that are
  // no single order: each is the site's, and nothing is passed on.
  for (const path of ["/orders/", "/orders/?page=2&filter=open", "/orders/./"]) {
    assert.equal(await handle(get(path, { cookie: "session=of-alice" }), told), null, path);
  }
  await Promise.all(sent);
  assert.deepEqual(there.came.map((one) => one.url), []);
  // A caller the wall keeps out is told of at the start, with nothing
  // of what was asked. The owner is let in, and nothing leaves.
  const kept_out = await handle(get("/orders/17?token=a-private-word", { cookie: "session=of-bob" }), told);
  assert.equal(kept_out.status, 404);
  assert.equal(await handle(get("/orders/17", { cookie: "session=of-alice" }), told), null);
  await Promise.all(sent);
  assert.deepEqual(there.came.map((one) => one.url), ["/orders/"]);

  // A wall that does not say where it is told leaves the start a path
  // of the list like any other: what is asked under it is passed on.
  const unsaid = handoff({ host: there.host, key: KEY, walls: [{ match: /^\/orders\/[^/]+$/, allow: may_read }] });
  await unsaid(get("/"), told);
  await unsaid(get("/orders/?page=2", { cookie: "session=of-alice" }), told);
  await Promise.all(sent);
  assert.equal(there.came.at(-1).url, "/orders/?page=2");
  // Where it is told names a path, and one that is in the part's reach.
  assert.throws(() => handoff({ host: there.host, key: KEY, walls: [{ match: /^\/orders\/[^/]+$/, allow: may_read, told: "" }] }), TypeError);
});

test("behind a wall a route that is there and one that is not are answered alike to whoever is not let in", async (t) => {
  const there = await elsewhere(QUIET);
  t.after(there.close);
  const staff = (request) => request.headers.get("cookie") === "session=of-the-staff";
  const missing = () => new Response("the site has no such page", { status: 404, headers: { "x-powered-by": "the site" } });
  const handle = handoff({ host: there.host, key: KEY, walls: [{ under: "/api/v1/admin/", allow: staff, missing }] });
  await handle(get("/"), from("203.0.113.7"));

  // A stranger and a customer of the site, at a route the site has and
  // at one it has not, however the path is spelled.
  const seen = new Set();
  for (const cookie of [undefined, "session=of-a-customer"]) {
    for (const path of ["/api/v1/admin/customers", "/api/v1/admin/nothing", "/API/v1/Admin/customers", "/api/v1//admin/x", "/api/v1/admin%2Fcustomers", "/api/v1/admin"]) {
      const answer = await handle(get(path, cookie ? { cookie } : {}), from("203.0.113.7"));
      seen.add(`${answer.status} ${answer.headers.get("x-powered-by")} ${await answer.text()}`);
    }
  }
  assert.deepEqual([...seen], ["404 the site the site has no such page"]);
  // What only begins like the part is none of it.
  assert.equal(await handle(get("/api/v1/administrators"), from("203.0.113.7")), null);

  // The staff are the site's: nothing of their request leaves it, though
  // the list has the path.
  await new Promise((later) => setTimeout(later, 50));
  const told = there.came.length;
  assert.equal(await handle(get("/api/v1/admin/customers", { cookie: "session=of-the-staff" }), from("203.0.113.9")), null);
  await new Promise((later) => setTimeout(later, 50));
  assert.equal(there.came.length, told);
  // Each caller who was kept out was passed on, so that the owner is told.
  assert.equal(told, 12);
  assert.ok(there.came.every((sent) => sent.headers.cookie === undefined));
});

test("only an answer of true lets a caller in, and a wall stands when nothing else does", async (t) => {
  const there = await elsewhere(QUIET);
  t.after(there.close);
  // The address is down and no list ever came: the wall is the site's
  // own and is decided all the same, at once.
  there.state.down = true;
  const said = { value: true };
  const went_wrong = [];
  const handle = handoff({
    host: there.host,
    key: KEY,
    patience: 2_000,
    walls: [
      {
        under: "/admin",
        patience: 50,
        allow: () => (typeof said.value === "function" ? said.value() : said.value),
        failed: (error) => went_wrong.push(error.message),
      },
    ],
  });
  const began = performance.now();
  assert.equal(await handle(get("/admin/reports"), from("203.0.113.7")), null);
  assert.ok(performance.now() - began < 300, "a wall waited for the list");
  for (const not_true of [
    false,
    1,
    "yes",
    undefined,
    () => {
      throw new Error("the sign-in is down");
    },
    () => new Promise(() => {}),
  ]) {
    said.value = not_true;
    const answer = await handle(get("/admin/reports"), from("203.0.113.7"));
    assert.equal(answer?.status, 404, String(not_true));
    await answer.text();
  }
  // Of an answer that is not `true` nothing went wrong; of a decision
  // that failed, and of one that did not come, the owner is told.
  assert.deepEqual(went_wrong, ["the sign-in is down", "a wall's decision did not come in 50 milliseconds"]);
  // By itself, with no address to hand anything over to.
  const keep = wall({ match: /\.js\.map$/, allow: (request) => request.headers.get("x-team") === "build" });
  assert.equal((await keep(get("/assets/app.js.map"))).status, 404);
  assert.equal(await keep(get("/assets/app.js.map", { "x-team": "build" })), null);
  assert.equal(await keep(get("/assets/app.js")), null);
  // A wall whose own answer fails still keeps the caller out.
  const failing = wall({
    under: "/admin",
    allow: () => false,
    missing: () => {
      throw new Error("the page could not be made");
    },
    failed: (error) => went_wrong.push(error.message),
  });
  assert.equal((await failing(get("/admin"))).status, 404);
  assert.equal(went_wrong.at(-1), "the page could not be made");
  assert.throws(() => wall({ under: "/admin" }), TypeError);
  assert.throws(() => wall({ allow: () => true }), TypeError);
});

test("a request is at the path that is the whole of it, else at the longest start of it, as the address itself has it", async (t) => {
  // A start where nothing is answered, a longer start under it where
  // something is, and under the site's address for a model one path
  // that is not the model's.
  const there = await elsewhere(
    [
      { path: "/api/admin/", match: "prefix", model: false, trail: false, answers: false },
      { path: "/api/admin/exports/", match: "prefix", model: false, trail: true, answers: true },
      { path: "/llm/", match: "prefix", model: true, trail: false, answers: true },
      { path: "/llm/health", match: "exact", model: false, trail: false, answers: true },
    ],
    { "/api/admin/exports/7": { status: 200, body: "an export" }, "/llm/health": { status: 200, body: "well" } },
  );
  t.after(there.close);
  const handle = handoff({ host: there.host, key: KEY });
  // The longer start decides: what is answered there is the answer.
  const answer = await handle(get("/api/admin/exports/7"), from("203.0.113.7"));
  assert.equal(await answer?.text(), "an export");
  // The whole path decides before any start: it is not the model's, so
  // neither the key a request presents nor its body leaves the site.
  const asked = new Request("https://www.shop.internal/llm/health", { method: "POST", headers: { authorization: "Bearer of-a-real-sign-in" }, body: "a body" });
  await (await handle(asked, from("203.0.113.7"))).text();
  assert.equal(there.came.at(-1).headers.authorization, undefined);
  assert.equal(there.came.at(-1).body, "");
});

test("every spelling in the list every implementation is held to reads as the list says", async () => {
  const { readFile } = await import("node:fs/promises");
  const list = JSON.parse(await readFile(new URL("../../vectors/plain.json", import.meta.url), "utf8"));
  for (const group of list.groups) {
    for (const [spelled, read] of group.cases) assert.equal(plain(spelled), read, `${spelled}: ${group.why}`);
  }
});

test("where a wall's decision could not be had, a wall with a pattern gives its owner's own answer for that, kept by no cache", async (t) => {
  const said = { value: false };
  const went_wrong = [];
  const single = {
    match: /^\/orders\/[^/]+$/,
    patience: 50,
    allow: () => (typeof said.value === "function" ? said.value() : said.value),
    // What the owner says where the store could not be asked, with
    // what a page says of caches of its own accord.
    undecided: () => new Response("try again in a moment", { status: 503, headers: { "cache-control": "public, max-age=60", "retry-after": "5" } }),
    failed: (error) => went_wrong.push(error.message),
  };
  const keep = wall(single);
  // A decision that was made, and was no: as for an order that is not
  // there.
  assert.equal((await keep(get("/orders/17"))).status, 404);
  // One that failed, at once or later, and one that did not come.
  const down = () => {
    throw new Error("the store is down");
  };
  for (const failing of [down, async () => down(), () => new Promise(() => {})]) {
    said.value = failing;
    const answer = await keep(get("/orders/17"));
    assert.deepEqual([answer.status, await answer.text(), answer.headers.get("cache-control"), answer.headers.get("retry-after")], [503, "try again in a moment", "private, no-store", "5"]);
  }
  assert.deepEqual(went_wrong, ["the store is down", "the store is down", "a wall's decision did not come in 50 milliseconds"]);
  said.value = true;
  assert.equal(await keep(get("/orders/17")), null);
  // Where that answer fails or is none, the caller is answered as one
  // who is kept out.
  said.value = down;
  const no_page = () => {
    throw new Error("no page for it");
  };
  for (const broken of [no_page, () => "try again"]) {
    const answer = await wall({ ...single, undecided: broken })(get("/orders/17"));
    assert.deepEqual([answer.status, answer.headers.get("cache-control")], [404, "private, no-store"]);
  }
  assert.ok(went_wrong.includes("no page for it"));
  // It is for a wall with a pattern. Under a part it would say that
  // the part is kept, and it is something to call.
  assert.throws(() => wall({ under: "/admin", allow: () => true, undecided: single.undecided }), TypeError);
  assert.throws(() => wall({ match: /x/, allow: () => true, undecided: "try again" }), TypeError);

  // In a hand-off the owner is told of a caller the wall keeps out,
  // and of nobody whose decision could not be had: a customer whose
  // store failed is no stranger.
  const there = await elsewhere([{ path: "/orders/", match: "prefix", model: false, trail: false, answers: false }]);
  t.after(there.close);
  const handle = handoff({ host: there.host, key: KEY, walls: [{ ...single, told: "/orders/" }] });
  await handle(get("/"), from("203.0.113.7"));
  const sent = [];
  const telling = { address: "203.0.113.7", waitUntil: (going) => sent.push(going) };
  said.value = false;
  assert.equal((await handle(get("/orders/17"), telling)).status, 404);
  await Promise.all(sent);
  assert.equal(there.came.length, 1);
  said.value = down;
  assert.equal((await handle(get("/orders/17"), telling)).status, 503);
  await Promise.all(sent);
  assert.equal(there.came.length, 1);
});

test("where walls overlap, an answer for a decision that could not be had is given only to a caller every other wall lets in", async (t) => {
  const there = await elsewhere([{ path: "/admin/", match: "prefix", model: false, trail: false, answers: false }]);
  t.after(there.close);
  // Single orders of the staff's part, whose store is down, inside the
  // part itself: in either order.
  const orders = {
    match: /^\/admin\/orders\/[^/]+$/,
    allow: () => {
      throw new Error("the store is down");
    },
    undecided: () => new Response("try again in a moment", { status: 503 }),
    failed: () => {},
  };
  const part = { under: "/admin", allow: (request) => request.headers.get("cookie") === "session=of-the-staff" };
  for (const walls of [[orders, part], [part, orders]]) {
    const handle = handoff({ host: there.host, key: KEY, walls });
    // A stranger is kept out of the part, and learns nothing of what
    // is in it: not that a rule was asked there.
    assert.equal((await handle(get("/admin/orders/17"), from("203.0.113.7"))).status, 404);
    // The staff, whom the part lets in, are told to try again.
    assert.equal((await handle(get("/admin/orders/17", { cookie: "session=of-the-staff" }), from("203.0.113.7"))).status, 503);
  }
});

test("a wall keeps every path in the list every implementation is held to, and leaves the rest", async () => {
  const { readFile } = await import("node:fs/promises");
  const list = JSON.parse(await readFile(new URL("../../vectors/wall.json", import.meta.url), "utf8"));
  // The path is given as the server was asked for it: an address of
  // the platform's own kind has its dots resolved before anybody sees it.
  const asked = (keep, path) => keep(new Request("https://www.shop.internal/"), { path });
  for (const part of list.parts) {
    const keep = wall({ under: part.under, allow: () => false });
    for (const path of part.kept) assert.equal((await asked(keep, path))?.status, 404, `${part.under} keeps ${path}`);
    for (const path of part.left) assert.equal(await asked(keep, path), null, `${part.under} leaves ${path}`);
  }
  // A path with more segments than a path is read to is kept by every
  // wall, wherever it leads.
  const staff = wall({ under: "/admin", allow: () => false });
  assert.equal(await asked(staff, "/x".repeat(list.deepest)), null);
  assert.equal((await asked(staff, "/x".repeat(list.deepest + 1)))?.status, 404);
  // A pattern is tried on every place the path stands at as well.
  const maps = wall({ match: /\.js\.map$/, allow: () => false });
  assert.equal((await asked(maps, "/assets/app.js.map"))?.status, 404);
  assert.equal((await asked(maps, "/assets/app.js.map/../x"))?.status, 404);
  assert.equal(await asked(maps, "/assets/app.js"), null);
});

test("a part named with a letter beyond ASCII is kept, however the letter is written", async () => {
  const office = wall({ under: "/büro", allow: () => false });
  for (const path of ["/büro/akten", "/b%C3%BCro/akten", "/B%c3%bcro", "/büro"]) {
    assert.equal((await office(new Request(`https://www.shop.internal${path}`)))?.status, 404, path);
  }
  assert.equal(await office(new Request("https://www.shop.internal/buro/akten")), null);
});

test("a path with parameters in it is read as the server behind may read it", () => {
  for (const [spelled, read] of [
    ["/admin;v=1/users", "/admin/users"],
    ["/admin;/users", "/admin/users"],
    ["/api/..;/admin/users", "/admin/users"],
    ["/admin/users;jsessionid=1", "/admin/users"],
    ["/admin/;x/users", "/admin/users"],
    ["/.env;x", "/.env"],
    ["/admin%3Bv=1/users", "/admin/users"],
  ]) {
    assert.equal(plain(spelled), read, spelled);
  }
});

test("where walls overlap a caller is let in only by every one of them, in whatever order they stand", async () => {
  const who = (request) => request.headers.get("x-role");
  const staff = { under: "/admin", allow: (request) => ["staff", "owner"].includes(who(request)) };
  const owner = { under: "/admin/billing", allow: (request) => who(request) === "owner" };
  for (const walls of [[staff, owner], [owner, staff]]) {
    const handle = handoff({ host: "http://127.0.0.1:9", key: KEY, walls });
    assert.equal((await handle(get("/admin/billing/invoices", { "x-role": "staff" }), from("203.0.113.7")))?.status, 404);
    assert.equal(await handle(get("/admin/billing/invoices", { "x-role": "owner" }), from("203.0.113.7")), null);
    assert.equal(await handle(get("/admin/users", { "x-role": "staff" }), from("203.0.113.7")), null);
    assert.equal((await handle(get("/admin/users"), from("203.0.113.7")))?.status, 404);
  }
});

test("a pattern keeps every request it fits, whatever marks it was written with, and a wall's own answer is kept by no cache", async () => {
  // A pattern marked to go on from where it last stopped fits only
  // every other time it is tried.
  const keep = wall({ match: /\.js\.map$/g, allow: () => false });
  for (let time = 0; time < 4; time += 1) {
    const answer = await keep(get("/assets/app.js.map"));
    assert.equal(answer?.status, 404, `the ${time + 1}. time`);
    assert.equal(answer.headers.get("cache-control"), "private, no-store");
  }
  assert.throws(() => wall({ match: "/admin", allow: () => true }), TypeError);
});

test("a wall that names nothing is not made, and what goes wrong in its owner's code is told", async (t) => {
  // A setting that was read from nowhere names nothing, and would keep
  // the whole of a site.
  for (const told of [{ under: "" }, { under: " " }, { match: new RegExp("") }]) {
    assert.throws(() => wall({ ...told, allow: () => true }), TypeError, JSON.stringify(told));
  }
  assert.equal((await wall({ under: "/", allow: () => false })(get("/about")))?.status, 404);

  // What goes wrong keeps the caller out, and the owner's function is
  // told of it.
  const told = [];
  const failing = wall({
    under: "/admin",
    allow: () => {
      throw new Error("the list of the staff could not be read");
    },
    missing: () => {
      throw new Error("the page could not be made");
    },
    failed: (error) => told.push(error.message),
  });
  assert.equal((await failing(get("/admin/users")))?.status, 404);
  assert.deepEqual(told, ["the list of the staff could not be read", "the page could not be made"]);
  // With no such function it is written where the platform writes what
  // goes wrong. So is a decision that did not come in time.
  const written = t.mock.method(console, "error", () => {});
  assert.equal((await wall({ under: "/admin", allow: () => new Promise(() => {}), patience: 20 })(get("/admin/users")))?.status, 404);
  assert.equal(written.mock.callCount(), 1);
  assert.match(String(written.mock.calls[0].arguments[1]), /did not come in 20 milliseconds/);
});

test("what a caller who is kept out gets is an answer that no cache may keep, whoever made it", async () => {
  const says_otherwise = () => new Response("nothing here", { status: 404, headers: { "cache-control": "public, max-age=60", "x-made-by": "the owner" } });
  const answer = await wall({ under: "/admin", allow: () => false, missing: says_otherwise })(get("/admin/users"));
  assert.deepEqual([answer.status, await answer.text(), answer.headers.get("cache-control"), answer.headers.get("x-made-by")], [404, "nothing here", "private, no-store", "the owner"]);
  // What is no answer is answered for with the wall's own, and told.
  for (const none of ["nothing here", 404, {}, undefined, null]) {
    const told = [];
    const bare = await wall({ under: "/admin", allow: () => false, missing: () => none, failed: (error) => told.push(error) })(get("/admin/users"));
    assert.deepEqual([bare.status, await bare.text(), told.length], [404, "Not Found\n", 1], JSON.stringify(none));
  }
});

test("of a caller a wall keeps out, the owner is told the part and nothing of what was asked there", async (t) => {
  const there = await elsewhere(QUIET);
  t.after(there.close);
  const handle = handoff({ host: there.host, key: KEY, walls: [{ under: "/api/v1/admin", allow: () => false }] });
  await handle(get("/"), from("203.0.113.7"));
  const sent = [];
  await handle(get("/api/v1/admin/customers/jane.roe@firm.internal?reset=a-private-word", { cookie: "session=run-out" }), {
    address: "203.0.113.7",
    waitUntil: (going) => sent.push(going),
  });
  await Promise.all(sent);
  assert.equal(there.came.length, 1);
  assert.equal(there.came[0].url, "/api/v1/admin/");
  assert.equal(there.came[0].headers["x-client-address"], "203.0.113.7");
  assert.equal(there.came[0].headers.cookie, undefined);
});

test("whatever goes wrong in telling the owner of a caller who is kept out, the caller is answered as one who is", async (t) => {
  const there = await elsewhere(QUIET);
  t.after(there.close);
  const went_wrong = [];
  const handle = handoff({ host: there.host, key: KEY, failed: (error) => went_wrong.push(error.message), walls: [{ under: "/api/v1/admin", allow: () => false }] });
  await handle(get("/"), from("203.0.113.7"));
  const answer = await handle(get("/api/v1/admin/customers"), {
    address: "203.0.113.7",
    waitUntil: () => {
      throw new Error("the platform would not wait");
    },
  });
  // An answer of another kind, as the failure itself would be, would
  // say that the part is one the owner is told of.
  assert.equal(answer?.status, 404);
  assert.equal(await answer.text(), "Not Found\n");
  assert.deepEqual(went_wrong, ["the platform would not wait"]);
});

test("the time a decision may take begins as it is asked for, and not as it gives what is awaited", async () => {
  // A decision that works for a while before it awaits anything has
  // used that much of its time, and is not given it again.
  const works_then_waits = () => {
    const until = performance.now() + 150;
    while (performance.now() < until);
    return new Promise(() => {});
  };
  const began = performance.now();
  const answer = await wall({ under: "/admin", allow: works_then_waits, patience: 200, failed: () => {} })(get("/admin/users"));
  const took = Math.round(performance.now() - began);
  assert.equal(answer?.status, 404);
  assert.ok(took < 300, `the caller waited ${took} ms for a decision that had 200`);
});

test("no more than a few requests are on their way at once, and the owner's log is told how many were not sent", async (t) => {
  const there = await elsewhere(QUIET);
  t.after(there.close);
  const said = [];
  const handle = handoff({ host: there.host, key: KEY, failed: (error) => said.push(error.message), walls: [{ under: "/api/v1/admin", allow: () => false }] });
  await handle(get("/"), from("203.0.113.7"));
  there.state.slow = 200;
  const sent = [];
  for (let number = 0; number < 100; number += 1) {
    await handle(get(`/api/v1/admin/${number}`), { address: "203.0.113.7", waitUntil: (going) => sent.push(going) });
  }
  await Promise.all(sent);
  assert.equal(there.came.length, 32);
  assert.deepEqual(said, ["68 requests were not passed on: 32 were on their way already"]);
});
