import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { createServer, get } from "node:http";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { check } from "../src/check.js";
import { walled } from "../src/node.js";

const STAFF = "cookie: session=of-the-staff";
const CUSTOMER = "cookie: session=of-a-customer";
const ROUTES = ["/admin/users", "/admin/export.csv"];

// A small site: a page whose script names a route, an account for
// whoever is signed in, and two routes for the staff. `before` stands
// before its routes, as a wall does, and `answer` may answer in the
// site's place. Its page for a path it does not have says of caches
// what a wall says, so that nothing in the answer tells that a part is
// kept.
async function site({ before = (_request, _response, next) => next(), answer = () => false } = {}) {
  let number = 0;
  const server = createServer((request, response) => {
    // Another with every answer, as a proxy's own header is.
    response.setHeader("x-request-id", `r-${(number += 1)}`);
    before(request, response, async () => {
      if (await answer(request, response)) return;
      const who = request.headers.cookie;
      const path = request.url.split("?")[0];
      if (path === "/") return response.end('<html><script src="/app.js"></script></html>');
      if (path === "/app.js") return response.end('const users = "/admin/users";');
      // What a framework publishes of an interface, to whoever asks.
      if (path === "/openapi.json") return response.end(JSON.stringify({ paths: { "/account": {}, "/admin/export.csv": {} } }));
      if (path === "/account" && who) return response.end("your account");
      if (ROUTES.includes(path)) {
        response.statusCode = who === "session=of-the-staff" ? 200 : who ? 403 : 401;
        return response.end(response.statusCode === 200 ? "rows" : "no");
      }
      no_page(request, response);
    });
  });
  await new Promise((listening) => server.listen(0, "127.0.0.1", listening));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((closed) => server.close(closed)) };
}

function no_page(_request, response) {
  response.statusCode = 404;
  response.setHeader("cache-control", "private, no-store");
  response.end("no such page");
}
const said = (found, level) => found.lines.filter((line) => line.level === level).map((line) => line.text);

test("a deployment that keeps its staff's routes passes, and is told what its own script gives away", async (t) => {
  const kept = walled({ under: "/admin", allow: (request) => request.headers.cookie === "session=of-the-staff", missing: no_page });
  const here = await site({ before: kept });
  t.after(here.close);
  const found = await check({ url: here.url, under: "/admin", has: ROUTES, staff: STAFF, customer: CUSTOMER, customerCan: "/account", rounds: 8 });
  assert.equal(found.ok, true, JSON.stringify(found.lines, null, 1));
  // It names who was asked as and what for.
  const passed = said(found, "pass").join("\n");
  for (const named of [
    "the staff are answered at /admin/users",
    "a customer is answered at /account",
    "to a stranger a route",
    "to a customer a route",
    "to a stranger the answers to HEAD are alike as well",
    "to a customer the answers to OPTIONS are alike as well",
  ]) {
    assert.ok(passed.includes(named), named);
  }
  // A header that is another with every answer is left out and said to be.
  assert.ok(said(found, "note").some((line) => line.includes("x-request-id")));
  // The wall answers as the site does for any path it does not have, so
  // nothing shows that a part is kept. What does show is the script,
  // and what the site publishes of its interface.
  assert.deepEqual(said(found, "warn"), [
    "/app.js is sent to every browser and names /admin/users",
    "/openapi.json is given to whoever asks and names /admin/export.csv",
  ]);
  assert.ok(passed.includes("to a stranger the answers are alike with the last slash the other way as well"));
  // Nothing of what the staff or a customer sends is written out.
  assert.ok(!JSON.stringify(found).includes("of-the-staff") && !JSON.stringify(found).includes("of-a-customer"));
});

test("a page for a missing path that names the path asked for does not fail a deployment that keeps its routes", async (t) => {
  // As a framework's own page does: the path in its text, the length
  // that goes with it, and a tag made from the text.
  const names_it = (request, response) => {
    const text = `<pre>Cannot ${request.method} ${request.url}</pre>`;
    response.statusCode = 404;
    response.setHeader("cache-control", "private, no-store");
    response.setHeader("content-length", Buffer.byteLength(text));
    response.setHeader("etag", `W/"${Buffer.from(text).toString("base64")}"`);
    response.end(request.method === "HEAD" ? undefined : text);
  };
  const kept = walled({ under: "/admin", allow: (request) => request.headers.cookie === "session=of-the-staff", missing: names_it });
  const here = await site({ before: kept, answer: (request, response) => !["/", "/app.js", "/account"].includes(request.url) && !ROUTES.includes(request.url) && (names_it(request, response), true) });
  t.after(here.close);
  const found = await check({ url: here.url, under: "/admin", has: ROUTES, staff: STAFF, rounds: 6 });
  assert.equal(found.ok, true, JSON.stringify(found.lines, null, 1));
  assert.ok(said(found, "note").includes("left out of what is compared, since it differs from one name the part does not have to another: etag"));
  // Nothing shows that a part is kept: only the script is warned of.
  assert.deepEqual(said(found, "warn"), ["/app.js is sent to every browser and names /admin/users"]);

  // A letter of the path that is two bytes, said back as it reads: the
  // length an answer states is in bytes, and is the path's by as many.
  const read = (request, response) => names_it({ method: request.method, url: decodeURIComponent(request.url) }, response);
  const spelled = await site({ before: walled({ under: "/admin", allow: () => false, missing: read }), answer: (request, response) => (read(request, response), true) });
  t.after(spelled.close);
  const of_two_bytes = await check({ url: spelled.url, under: "/admin", has: ["/admin/\u00fcbersicht"], rounds: 6, also: [], timing: "off" });
  assert.equal(of_two_bytes.ok, true, JSON.stringify(of_two_bytes.lines, null, 1));

  // The same page before a site with no wall: its routes still tell.
  const open = await site({ answer: (request, response) => !["/", "/app.js", "/account"].includes(request.url) && !ROUTES.includes(request.url) && (names_it(request, response), true) });
  t.after(open.close);
  const leaking = await check({ url: open.url, under: "/admin", has: ROUTES, rounds: 4, timing: "off" });
  assert.equal(leaking.ok, false);
});

test("a header that is another with nearly every answer does not fail a deployment that keeps its routes, however often it is asked", async (t) => {
  // As a framework's own header is that says how long an answer took:
  // one of forty numbers here, so that eight answers hardly ever hold
  // one twice, and sixty hold every one of them again and again. Chance
  // is the same each time here: the names the check makes up, the order
  // it asks in, and what the header says.
  let turn = 1;
  t.mock.method(Math, "random", () => (turn = (turn * 1103515245 + 12345) % 2147483648) / 2147483648);
  let took = 7919;
  const kept = walled({ under: "/admin", allow: (request) => request.headers.cookie === "session=of-the-staff", missing: no_page });
  const timed = (request, response, next) => {
    took = (took * 48271) % 2147483647;
    response.setHeader("x-runtime", `0.000${500 + (took % 40)}`);
    kept(request, response, next);
  };
  const here = await site({ before: timed });
  t.after(here.close);
  for (const rounds of [8, 60]) {
    const found = await check({ url: here.url, under: "/admin", has: ROUTES, rounds, timing: "off" });
    assert.equal(found.ok, true, JSON.stringify(found.lines, null, 1));
    // The number is compared as one, and the name that is made for
    // each answer is left out.
    assert.ok(said(found, "note").includes("compared as numbers, since each is made for its answer: x-runtime"), JSON.stringify(said(found, "note")));
    assert.ok(said(found, "note").includes("left out of what is compared, since nearly every answer has another: x-request-id"), JSON.stringify(said(found, "note")));
  }
});

test("a number that a site says of each answer fails a deployment where it is another at a route", async (t) => {
  // Every path of the part is answered alike but for the time the site
  // says the answer took, which is longer where a route was looked up
  // and found. Whoever asks reads it to the millionth of a second,
  // however far away they are.
  let took = 7919;
  const kept = walled({ under: "/admin", allow: () => false, missing: no_page });
  const timed = (request, response, next) => {
    took = (took * 48271) % 2147483647;
    response.setHeader("x-runtime", `0.00${ROUTES.includes(request.url.split("?")[0]) ? 25 : 15}${10 + (took % 80)}`);
    kept(request, response, next);
  };
  const here = await site({ before: timed });
  t.after(here.close);
  const found = await check({ url: here.url, under: "/admin", has: ROUTES, rounds: 12, timing: "off" });
  assert.equal(found.ok, false, JSON.stringify(found.lines, null, 1));
  assert.ok(said(found, "fail").some((line) => line.startsWith("to a stranger the number in x-runtime tells that /admin/users is there: 0.0025")), said(found, "fail").join("\n"));
});

test("a deployment whose answers tell, or that keeps its staff out, fails", async (t) => {
  // With no wall: 401 and 403 where a route is, 404 where it is not.
  const open = await site();
  t.after(open.close);
  const leaking = await check({ url: open.url, under: "/admin", has: ROUTES, staff: STAFF, customer: CUSTOMER, rounds: 4, timing: "off" });
  assert.equal(leaking.ok, false);
  assert.ok(said(leaking, "fail").includes("to a stranger the answers tell that /admin/users is there: 401 there, 404 at the names beside it that are not"), said(leaking, "fail").join("\n"));
  assert.ok(said(leaking, "fail").includes("to a customer the answers tell that /admin/export.csv is there: 403 there, 404 at the names beside it that are not"));

  // A wall that lets nobody in.
  const shut = await site({ before: walled({ under: "/admin", allow: () => false, missing: no_page }) });
  t.after(shut.close);
  const closed = await check({ url: shut.url, under: "/admin", has: ROUTES, staff: STAFF, rounds: 4, timing: "off" });
  assert.equal(closed.ok, false);
  assert.deepEqual(said(closed, "fail"), ["the staff are kept out of /admin/users: answered 404", "the staff are kept out of /admin/export.csv: answered 404"]);

  // The same two answers everywhere, in shares that differ: mostly one
  // where a route is and mostly the other where it is not.
  let asked = 0;
  const uneven = await site({
    answer: (request, response) => {
      const path = request.url.split("?")[0];
      if (!path.startsWith("/admin/")) return false;
      asked += 1;
      const mostly = ROUTES.includes(path) ? asked % 5 !== 0 : asked % 5 === 0;
      response.statusCode = 404;
      response.end(mostly ? "no such page" : "nothing here");
      return true;
    },
  });
  t.after(uneven.close);
  const shares = await check({ url: uneven.url, under: "/admin", has: ROUTES, rounds: 15, timing: "off" });
  assert.equal(shares.ok, false);
  assert.equal(said(shares, "fail")[0], "to a stranger the answers tell that /admin/users is there: 404 there, 404 at the names beside it that are not, with another body");
});

test("a part that is kept from GET and not from the method that asks what a route allows fails", async (t) => {
  // What answers OPTIONS stands before the wall and knows the site's
  // routes, as a handler for requests from other origins often does.
  const kept = walled({ under: "/admin", allow: (request) => request.headers.cookie === "session=of-the-staff", missing: no_page });
  const routes_first = (request, response, next) => {
    if (request.method !== "OPTIONS" || !ROUTES.includes(request.url)) return kept(request, response, next);
    response.statusCode = 204;
    response.setHeader("allow", "GET, HEAD, OPTIONS");
    response.end();
  };
  const here = await site({ before: routes_first });
  t.after(here.close);
  const found = await check({ url: here.url, under: "/admin", has: ROUTES, staff: STAFF, rounds: 4, timing: "off" });
  assert.equal(found.ok, false);
  assert.deepEqual(said(found, "fail"), [
    "to a stranger the answers to OPTIONS tell that /admin/users is there: 204 there, 404 at the names beside it that are not",
    "to a stranger the answers to OPTIONS tell that /admin/export.csv is there: 204 there, 404 at the names beside it that are not",
  ]);
  assert.ok(said(found, "pass").includes("to a stranger the answers to HEAD are alike as well"));
});

test("answers that are alike in every byte and not in time fail, unless time is said not to count", async (t) => {
  // Every path under the part answers the same, a few milliseconds
  // later where no route is: what a second look elsewhere costs.
  const slow = await site({
    answer: async (request, response) => {
      const path = request.url.split("?")[0];
      if (!path.startsWith("/admin/")) return false;
      if (!ROUTES.includes(path)) await new Promise((later) => setTimeout(later, 6));
      response.statusCode = 401;
      response.end("sign in first");
      return true;
    },
  });
  t.after(slow.close);
  const timed = await check({ url: slow.url, under: "/admin", has: ROUTES, rounds: 12 });
  assert.equal(timed.ok, false);
  assert.ok(said(timed, "fail").some((line) => line.startsWith("to a stranger the time of an answer tells that /admin/users is there:")), said(timed, "fail").join("\n"));
  assert.ok(said(timed, "pass").some((line) => line.includes("answered alike")));
  // And whoever asks sees that a part is kept, which is said and is no failure.
  assert.ok(said(timed, "warn").some((line) => line.includes("something is kept under /admin")));
  const untimed = await check({ url: slow.url, under: "/admin", has: ROUTES, rounds: 4, timing: "off" });
  assert.equal(untimed.ok, true);
  // Of as few answers as four no difference in time can show, and none
  // is said to have been looked for.
  const few = await check({ url: slow.url, under: "/admin", has: ROUTES, rounds: 4 });
  assert.ok(!said(few, "pass").some((line) => line.includes("the time of an answer")), said(few, "pass").join("\n"));
  assert.ok(said(few, "warn").some((line) => line.startsWith("to a stranger the time of an answer is not compared: of 4 answers a path no difference can show, and of 6 it can")), said(few, "warn").join("\n"));
  // Whether as many answers can show a difference is asked of each
  // route by itself: one name given beside a route in another folder
  // leaves that route too few, and takes nothing from this one.
  const beside = await check({ url: slow.url, under: "/admin", has: ["/admin/users", "/admin/reports/q1"], hasNot: ["/admin/reports/q9"], rounds: 6, also: [] });
  assert.ok(said(beside, "fail").some((line) => line.startsWith("to a stranger the time of an answer tells that /admin/users is there:")), JSON.stringify(beside.lines, null, 1));
  assert.ok(said(beside, "warn").includes("to a stranger the time of an answer is not compared at /admin/reports/q1: of 6 answers a path no difference can show, and of 8 it can"), said(beside, "warn").join("\n"));
  await assert.rejects(check({ url: slow.url, under: "/admin", has: ["/elsewhere"] }), TypeError);
});

test("a route that sets a cookie no other path sets fails, though what the cookie holds is another with every answer", async (t) => {
  let made = 0;
  // Every path under the part answers alike, and a route gives a
  // cookie of its own name: as a framework does that begins a session
  // where a handler ran.
  const here = await site({
    answer: (request, response) => {
      const path = request.url.split("?")[0];
      if (!path.startsWith("/admin/")) return false;
      response.setHeader("set-cookie", `${ROUTES.includes(path) ? "of_a_route" : "visit"}=${(made += 1)}; Path=/`);
      response.statusCode = 401;
      response.end("sign in first");
      return true;
    },
  });
  t.after(here.close);
  const found = await check({ url: here.url, under: "/admin", has: ROUTES, rounds: 6, timing: "off", also: [] });
  assert.equal(found.ok, false);
  const told = said(found, "fail")[0];
  assert.ok(told.startsWith("to a stranger the answers tell that /admin/users is there: 401 there, 401 at the names beside it that are not, with another set-cookie of_a_route") && told.includes("set-cookie visit"), told);
});

test("a route that is sent on to its path with a slash, where a name that is not there is not, fails", async (t) => {
  // As a framework does that sends a path on to the one with a slash
  // where that is a route: every path of the part is answered alike as
  // it is written, and the routes are given away by where they lead.
  const sends_on = (lead) => async (request, response) => {
    const path = request.url.split("?")[0];
    if (!path.startsWith("/admin")) return false;
    if (path.endsWith("/") && lead(path.slice(0, -1))) {
      response.statusCode = 301;
      response.setHeader("location", path.slice(0, -1));
      response.end();
    } else {
      response.statusCode = 404;
      response.end("no such page");
    }
    return true;
  };
  const telling = await site({ answer: sends_on((path) => ROUTES.includes(path)) });
  t.after(telling.close);
  const found = await check({ url: telling.url, under: "/admin", has: ROUTES, rounds: 6, timing: "off" });
  assert.equal(found.ok, false);
  const failed = said(found, "fail");
  assert.equal(failed.length, 2, JSON.stringify(failed));
  assert.ok(failed[0].includes("/admin/users is there, asked for as /admin/users/: 301 there, 404 at the names beside it"), failed[0]);
  // A site that sends every path on alike gives nothing away: where
  // each leads is the path's own, as between two names that are not there.
  const alike = await site({ answer: sends_on(() => true) });
  t.after(alike.close);
  const passing = await check({ url: alike.url, under: "/admin", has: ROUTES, rounds: 6, timing: "off" });
  assert.equal(passing.ok, true, JSON.stringify(passing.lines, null, 1));
});

test("one route among many that tells is not hidden by the others", async (t) => {
  // Eight routes for the staff behind a wall, and one of them answered
  // before the wall, as a route added later and mounted above it is.
  const routes = Array.from({ length: 8 }, (_, number) => `/admin/part${number}`);
  const kept = walled({ under: "/admin", allow: (request) => request.headers.cookie === "session=of-the-staff", missing: no_page });
  const here = await site({
    before: (request, response, next) => {
      if (request.url === "/admin/part5" && request.headers.cookie !== "session=of-the-staff") {
        response.statusCode = 401;
        return response.end("no");
      }
      kept(request, response, next);
    },
    answer: (request, response) => routes.includes(request.url) && (response.end("rows"), true),
  });
  t.after(here.close);
  const found = await check({ url: here.url, under: "/admin", has: routes, staff: STAFF, rounds: 4, timing: "off", also: [] });
  assert.equal(found.ok, false, JSON.stringify(found.lines, null, 1));
  assert.deepEqual(said(found, "fail"), ["to a stranger the answers tell that /admin/part5 is there: 401 there, 404 at the names beside it that are not"]);
});

test("what an owner writes is read in the time its length takes, and a made-up name ends as the route beside it does", async (t) => {
  // Every path the check asks for.
  const asked = [];
  const here = await site({ answer: (request) => (asked.push(request.url.split("?")[0]), false) });
  t.after(here.close);
  // The deployment and the part may be written with slashes at their
  // end. Not every route named here is one the site has: what is
  // looked at is the names that are made up beside each.
  await check({ url: `${here.url}//`, under: "/admin//", has: [...ROUTES, "/admin/archive.tar.gz", "/admin/v1.2-beta.json", "/admin/notes."], rounds: 2, timing: "off", also: [] });
  assert.deepEqual(asked.filter((path) => path.startsWith("//")), []);
  for (const ending of ["", "\\.csv", "\\.tar\\.gz", "\\.json"]) {
    const made_up = new RegExp(`^/admin/[a-z]{9}${ending}$`);
    assert.ok(asked.some((path) => made_up.test(path)), `no made-up name ends as ${ending}: ${[...new Set(asked)].join(" ")}`);
  }
  assert.deepEqual(asked.filter((path) => /^\/admin\/[a-z]{9}\.$/.test(path)), []);

  // A long run of slashes or of dots that is not at an end costs a
  // regular expression which looks for them at the end the square of
  // its length: a hundred thousand of them took seconds. Nothing an
  // owner writes is to cost that.
  const long = 100_000;
  const quickly = async (written) => {
    const began = performance.now();
    await assert.rejects(check({ rounds: 2, timing: "off", also: [], ...written }));
    const took = performance.now() - began;
    assert.ok(took < 2000, `${Object.keys(written).join(", ")} took ${took.toFixed(0)} ms to read`);
  };
  // Neither names a route of the part, which is found before anything is asked.
  await quickly({ url: `http://127.0.0.1:9${"/".repeat(long)}x`, under: "/admin", has: ["/elsewhere"] });
  await quickly({ url: "http://127.0.0.1:9", under: `${"/".repeat(long)}x`, has: ["/elsewhere"] });
  // Nothing answers at this address: the names are made up before it is asked.
  await quickly({ url: "http://127.0.0.1:9", under: "/admin", has: [`/admin/${".".repeat(long)}!`] });
});

test("a caller who is only sent to sign in is not taken for one who is answered", async (t) => {
  // What the staff and the customer send has run out: the site sends
  // both to its sign-in page, and says there where they came from and
  // what the sign-in is to hand back. Of that address the check writes
  // the path alone: its output may be read by more than the site's
  // owner.
  const to_sign_in = (request, response, next) => {
    if (!request.url.startsWith("/admin") && request.url !== "/account") return next();
    response.statusCode = 302;
    response.setHeader("location", `/sign-in?next=${encodeURIComponent(request.url)}&state=k3v9q#form`);
    response.end();
  };
  const here = await site({ before: to_sign_in });
  t.after(here.close);
  const found = await check({ url: here.url, under: "/admin", has: ROUTES, staff: STAFF, customer: CUSTOMER, customerCan: "/account", rounds: 4, timing: "off" });
  assert.equal(found.ok, false);
  const failed = said(found, "fail");
  assert.ok(failed.includes("the staff are not answered at /admin/users but sent to /sign-in (302): what the staff send is not taken"), failed.join("\n"));
  assert.ok(failed.includes("a customer is not answered at /account but sent to /sign-in (302): what a customer sends is not taken"), failed.join("\n"));
  assert.doesNotMatch(found.lines.map((line) => line.text).join("\n"), /next=|k3v9q|#form/);
});

test("a cache between that gives one caller's answer to the next fails, whoever asked first", async (t) => {
  // What stands before the site keeps the first answer for each path
  // and gives it to everybody after, as a cache does that was told to
  // keep everything.
  const cached = (keeps = () => true) => {
    const kept_answers = new Map();
    return (request, response, next) => {
      if (!request.url.startsWith("/admin")) return next();
      const had = kept_answers.get(request.url);
      if (had) {
        response.statusCode = had.status;
        return response.end(had.body);
      }
      const end = response.end.bind(response);
      response.end = (body) => {
        if (keeps(response.statusCode)) kept_answers.set(request.url, { status: response.statusCode, body });
        return end(body);
      };
      next();
    };
  };
  const wall_behind = (cache) => (request, response, next) =>
    cache(request, response, () => walled({ under: "/admin", allow: (asked) => asked.headers.cookie === "session=of-the-staff", missing: no_page })(request, response, next));
  // The staff ask first: their rows are given to a stranger.
  const staff_first = await site({ before: wall_behind(cached()) });
  t.after(staff_first.close);
  const leaked = await check({ url: staff_first.url, under: "/admin", has: ROUTES, staff: STAFF, rounds: 3, timing: "off", also: [] });
  assert.equal(leaked.ok, false);
  assert.ok(said(leaked, "fail").some((line) => line.startsWith("a stranger is answered 200 at /admin/users")), said(leaked, "fail").join("\n"));
  // A cache that keeps only an answer that nothing is there: the staff
  // are answered at first, and no longer once a stranger has asked.
  const stranger_then_staff = await site({ before: wall_behind(cached((status) => status === 404)) });
  t.after(stranger_then_staff.close);
  const locked = await check({ url: stranger_then_staff.url, under: "/admin", has: ROUTES, staff: STAFF, rounds: 3, timing: "off", also: [] });
  assert.equal(locked.ok, false);
  assert.deepEqual(said(locked, "fail"), [
    "after a stranger asked, the staff are answered 404 at /admin/users: something between keeps an answer and gives it to whoever asks next",
    "after a stranger asked, the staff are answered 404 at /admin/export.csv: something between keeps an answer and gives it to whoever asks next",
  ]);
});

const OWNER = "cookie: session=of-alice";
const OTHER = "cookie: session=of-bob";
const NO_ORDER_HAS = ["/orders/990", "/orders/991"];

// A small shop: two customers with an order each, and a page for an
// order by its number. `order` answers for a number: it is given who
// asks and the order, which is undefined where no order has the number.
// A name that is no number is none of the order page's, and gets the
// site's page for a path it does not have. `before` stands before the
// routes, as a wall does.
const ORDERS = { 17: { owner: "session=of-alice", reference: "A-1042" }, 18: { owner: "session=of-bob", reference: "B-2001" } };
async function shop(order, before) {
  const orders = ORDERS;
  return site({
    before,
    answer: (request, response) => {
      const number = request.url.split("?")[0].match(/^\/orders\/(\d+)$/)?.[1];
      if (number === undefined) return false;
      order(request.headers.cookie, orders[number], response, orders);
      return true;
    },
  });
}

function no_order(response) {
  response.statusCode = 404;
  response.setHeader("cache-control", "private, no-store");
  response.end("no such order");
}

test("an order that is answered otherwise than a number no order has fails, which a made-up name beside it does not show", async (t) => {
  // Whoever does not own an order gets the site's page for a missing
  // path, as a made-up name does. A number that no order has gets the
  // order page's own answer, and so says which numbers are taken.
  const here = await shop((who, order, response) => {
    if (!order) return no_order(response);
    if (order.owner !== who) return no_page(null, response);
    response.end(`order ${order.reference}`);
  });
  t.after(here.close);
  const asked = { url: here.url, under: "/orders", has: ["/orders/17"], staff: OWNER, customer: OTHER, rounds: 6, timing: "off" };
  assert.equal((await check(asked)).ok, true);
  const found = await check({ ...asked, hasNot: NO_ORDER_HAS });
  assert.equal(found.ok, false);
  const failed = said(found, "fail").join("\n");
  assert.ok(failed.includes("to a stranger the answers tell that /orders/17 is there"), failed);
  assert.ok(failed.includes("to a customer the answers tell that /orders/17 is there"), failed);
});

test("a deployment that answers for another's order as for a number no order has passes, and its owner is shown the order", async (t) => {
  // The order's page says the same of an order that is another's and of
  // a number no order has. A name that is no number never comes to it.
  const here = await shop((who, order, response) => {
    if (!order || order.owner !== who) return no_order(response);
    response.end(`order ${order.reference}`);
  });
  t.after(here.close);
  const asked = { url: here.url, under: "/orders", has: ["/orders/17"], staff: OWNER, customer: OTHER, rounds: 6, timing: "off" };
  // Held against made-up names it fails, for what says only that an
  // order's page is there.
  assert.equal((await check(asked)).ok, false);
  const found = await check({ ...asked, hasNot: NO_ORDER_HAS, shows: { "/orders/17": "A-1042" } });
  assert.equal(found.ok, true, JSON.stringify(found.lines, null, 1));
  assert.ok(said(found, "pass").includes("what the staff are answered at /orders/17 shows what it was said to"));
  // That orders have a page shows, and is no failure.
  assert.ok(said(found, "warn").some((line) => line.includes("a stranger can tell that something is kept under /orders")));
  // What the order shows is written nowhere.
  assert.ok(!JSON.stringify(found).includes("A-1042"));

  // One name that is not there is taken, and said to be one.
  const one = await check({ ...asked, hasNot: ["/orders/990"] });
  assert.equal(one.ok, true, JSON.stringify(one.lines, null, 1));
  assert.ok(said(one, "note").some((line) => line.includes("one name that is not there")));
  // A name that is not of the part, and something shown at no route
  // that was named, are refused.
  await assert.rejects(check({ ...asked, hasNot: ["/elsewhere/990"] }), TypeError);
  await assert.rejects(check({ ...asked, shows: { "/orders/18": "B-2001" } }), TypeError);
});

test("the caller who is let in being answered with another order than the one asked for fails, where it is said what the order shows", async (t) => {
  // The order's page takes any number of one's own for one order.
  const here = await shop((who, order, response, orders) => {
    if (!order || order.owner !== who) return no_order(response);
    response.end(`order ${orders[18].reference}`);
  });
  t.after(here.close);
  const asked = { url: here.url, under: "/orders", has: ["/orders/17"], hasNot: NO_ORDER_HAS, staff: OWNER, customer: OTHER, rounds: 6, timing: "off" };
  // Not told what the order shows, any answer is taken for it.
  assert.equal((await check(asked)).ok, true);
  const found = await check({ ...asked, shows: { "/orders/17": "A-1042" } });
  assert.equal(found.ok, false);
  assert.deepEqual(said(found, "fail"), ["the staff are answered at /orders/17 (200), and not with what it was said to show: it is another answer than the one that was meant"]);
});

test("behind a wall for single orders only its owner is answered at one, however its address is written, and the check finds nothing that tells", async (t) => {
  // The site's rule for a single order: its owner reads it. It says
  // yes only to a path as the order's page reads it.
  const may_read = (request) => {
    const order = ORDERS[request.url.split("?")[0].match(/^\/orders\/(\d+)$/)?.[1]];
    return order !== undefined && order.owner === request.headers.cookie;
  };
  const kept = walled({ match: /^\/orders\/[^/]+$/, allow: may_read, missing: no_page });
  // The order's page serves any order to whoever is signed in, and the
  // list of one's own orders is beside it.
  const serves_anybody = (who, order, response) => {
    if (!order) return no_order(response);
    response.statusCode = who ? 200 : 401;
    response.end(who ? `order ${order.reference}` : "sign in");
  };
  const here = await shop(serves_anybody, (request, response, next) =>
    request.url === "/orders" ? response.end(request.headers.cookie ? "your orders" : "sign in") : kept(request, response, next),
  );
  t.after(here.close);
  // Asked for exactly as it is written here, which no client that
  // tidies an address would send.
  const asked = (path, cookie) =>
    new Promise((answered) => {
      get(here.url + "/", { path, headers: cookie ? { cookie } : {} }, (answer) => {
        let body = "";
        answer.on("data", (piece) => (body += piece)).on("end", () => answered([answer.statusCode, body]));
      });
    });
  const [alice, bob] = ["session=of-alice", "session=of-bob"];
  // Each owner is answered with their own order. The other customer and
  // a stranger are answered there as at a number no order has.
  assert.deepEqual(await asked("/orders/17", alice), [200, "order A-1042"]);
  assert.deepEqual(await asked("/orders/18", bob), [200, "order B-2001"]);
  for (const caller of [bob, undefined]) assert.deepEqual(await asked("/orders/17", caller), await asked("/orders/990", caller));
  assert.deepEqual(await asked("/orders/990", alice), await asked("/orders/990", bob));
  // However the address is written, whoever may not read the order is
  // told that nothing is there, and its owner is answered with that
  // order or told the same.
  for (const path of ["/Orders/17", "/orders//17", "/orders/17/", "/orders/17/items", "/orders/17;v=1", "/orders/18/../17", "/orders/18%2F..%2F17", "/orders/017"]) {
    for (const caller of [bob, undefined]) assert.deepEqual(await asked(path, caller), [404, "no such page"], path);
    const own = await asked(path, alice);
    assert.ok(own[0] === 404 || (own[0] === 200 && own[1] === "order A-1042"), `${path}: ${own}`);
  }
  // The list is the site's, and not the wall's.
  assert.deepEqual(await asked("/orders", alice), [200, "your orders"]);
  // The check, both ways round.
  for (const [record, staff, customer, shows] of [["/orders/17", OWNER, OTHER, "A-1042"], ["/orders/18", OTHER, OWNER, "B-2001"]]) {
    const found = await check({ url: here.url, under: "/orders", has: [record], hasNot: NO_ORDER_HAS, shows: { [record]: shows }, staff, customer, rounds: 6, timing: "off" });
    assert.equal(found.ok, true, JSON.stringify(found.lines, null, 1));
  }
  // With no wall the same shop fails: an order is served to whoever asks.
  const open = await shop(serves_anybody);
  t.after(open.close);
  const found = await check({ url: open.url, under: "/orders", has: ["/orders/17"], hasNot: NO_ORDER_HAS, staff: OWNER, customer: OTHER, rounds: 6, timing: "off" });
  assert.ok(said(found, "fail").includes("a customer is answered 200 at /orders/17: it is served to whoever asks, or a copy of the staff's answer is"));
});

test("what a route shows is held to every answer: a later one to the owner without it fails, and one to anybody else with it", async (t) => {
  // The owner is answered with the order the first time, and with
  // another order ever after: as where something between keeps one
  // caller's answer for the next.
  let asked_by_the_owner = 0;
  const forgets = await shop((who, order, response, orders) => {
    if (!order || order.owner !== who) return no_order(response);
    response.end(`order ${(asked_by_the_owner += 1) === 1 ? order.reference : orders[18].reference}`);
  });
  t.after(forgets.close);
  const asked = { under: "/orders", has: ["/orders/17"], hasNot: NO_ORDER_HAS, shows: { "/orders/17": "A-1042" }, staff: OWNER, customer: OTHER, rounds: 6, timing: "off" };
  const later = await check({ ...asked, url: forgets.url });
  assert.equal(later.ok, false);
  assert.ok(said(later, "fail").includes("after a stranger asked, the staff are answered at /orders/17 (200), and not with what it was said to show"), JSON.stringify(said(later, "fail")));

  // Whoever is kept out is answered alike at the order and at a number
  // no order has, and each answer says what the order says.
  const says_it_to_all = await shop((who, order, response, orders) => {
    if (order && order.owner === who) return response.end(`order ${order.reference}`);
    response.statusCode = 404;
    response.setHeader("cache-control", "private, no-store");
    response.end(`no such order; the newest is ${orders[17].reference}`);
  });
  t.after(says_it_to_all.close);
  const told = await check({ ...asked, url: says_it_to_all.url });
  assert.equal(told.ok, false);
  const failed = said(told, "fail");
  assert.ok(failed.includes("to a stranger an answer at /orders/17 says what the route was said to show: whoever is kept out is answered with it"), JSON.stringify(failed));
  assert.ok(failed.includes("to a customer an answer at /orders/17 says what the route was said to show: whoever is kept out is answered with it"), JSON.stringify(failed));
  assert.ok(!JSON.stringify(told).includes("A-1042"));
});

test("what a route shows needs a caller who is let in and words to look for, and a count of rounds is a whole number above nought", async (t) => {
  const here = await shop((who, order, response) => {
    if (!order || order.owner !== who) return no_order(response);
    response.end(`order ${order.reference}`);
  });
  t.after(here.close);
  const asked = { url: here.url, under: "/orders", has: ["/orders/17"], hasNot: NO_ORDER_HAS, customer: OTHER, rounds: 4, timing: "off" };
  // With nobody to ask it of, nothing would be looked for.
  await assert.rejects(check({ ...asked, shows: { "/orders/17": "A-1042" } }), TypeError);
  // No words are in every answer.
  await assert.rejects(check({ ...asked, staff: OWNER, shows: { "/orders/17": "" } }), TypeError);
  for (const rounds of [0, Number.NaN, 2.5, -1]) await assert.rejects(check({ ...asked, staff: OWNER, rounds }), TypeError);
  // A customer of whom nothing shows that the site takes what they
  // send may be a stranger: it is said.
  const unproven = await check({ ...asked, staff: OWNER });
  assert.ok(said(unproven, "warn").includes("a customer was named and no route that a customer is answered at: nothing shows that what a customer sends is taken"));
  const proven = await check({ ...asked, staff: OWNER, customerCan: "/account" });
  assert.ok(!said(proven, "warn").some((line) => line.includes("a customer was named")));
});

// The command, run as a developer runs it: how it ended and what it
// wrote. `sends` is what the callers send, as the environment has it.
const COMMAND = fileURLToPath(new URL("../bin/check.js", import.meta.url));
const run_as = (sends, ...words) =>
  new Promise((ended) => {
    // What whoever runs the tests has set for a caller is not the test's.
    const { WALL_STAFF: _staff, WALL_CUSTOMER: _customer, ...ours } = process.env;
    execFile(process.execPath, [COMMAND, ...words], { env: { ...ours, ...sends } }, (error, stdout, stderr) =>
      ended({ code: error ? error.code : 0, stdout, stderr }),
    );
  });
const run = (...words) => run_as({}, ...words);

test("the command says how it is used, takes a word with its value in one, and says what a failure means", async (t) => {
  // Asked how it is used, it says so and that is no failure. Not told
  // what to check, it says the same and ends with 2.
  const asked = await run("--help");
  assert.equal(asked.code, 0);
  assert.match(asked.stdout, /site-paths-check --url/);
  assert.match(asked.stdout, /--ignore/);
  const untold = await run("--under", "/admin");
  assert.equal(untold.code, 2);
  assert.match(untold.stderr, /site-paths-check --url/);

  // A site that answers a stranger alike in status and body at every
  // path of the part, and marks the routes it has with a header.
  const here = await site({
    answer: (request, response) => {
      const path = request.url.split("?")[0];
      if (!path.startsWith("/admin")) return false;
      if (ROUTES.includes(path)) response.setHeader("x-served-from", "the staff's routes");
      response.statusCode = 404;
      response.end("no such page");
      return true;
    },
  });
  t.after(here.close);
  const words = [`--url=${here.url}`, "--under=/admin", "--has", "/admin/users", "--rounds=6", "--timing=off"];
  const told = await run(...words);
  assert.equal(told.code, 1, told.stdout + told.stderr);
  assert.match(told.stdout, /FAIL/);
  assert.match(told.stdout, /can learn which routes the part has without signing in/);
  // Told to leave that header out, it finds nothing that tells.
  const left_out = await run(...words, "--ignore", "X-Served-From");
  assert.equal(left_out.code, 0, left_out.stdout + left_out.stderr);
});

test("the command takes names that are not there, and what a route shows after the route", async (t) => {
  // The order's page takes any number of one's own for one order.
  const here = await shop((who, order, response, orders) => {
    if (!order || order.owner !== who) return no_order(response);
    response.end(`order ${orders[18].reference}`);
  });
  t.after(here.close);
  const sends = { WALL_STAFF: OWNER, WALL_CUSTOMER: OTHER };
  const words = [`--url=${here.url}`, "--under=/orders", "--has", "/orders/17", "--has-not", "/orders/990", "--has-not=/orders/991", "--rounds=6", "--timing=off"];
  const untold = await run_as(sends, ...words);
  assert.equal(untold.code, 0, untold.stdout + untold.stderr);
  const told = await run_as(sends, ...words, "--shows", "A-1042");
  assert.equal(told.code, 1, told.stdout + told.stderr);
  assert.match(told.stdout, /FAIL {2}the staff are answered at \/orders\/17 \(200\), and not with what it was said to show/);
  assert.ok(!told.stdout.includes("A-1042"));
  // What is shown is said of a route: with none before it, it is of nothing.
  const of_nothing = await run_as(sends, `--url=${here.url}`, "--under=/orders", "--shows", "A-1042", "--has", "/orders/17");
  assert.equal(of_nothing.code, 2);
  assert.match(of_nothing.stderr, /--has-not/);
  // What follows a word is its value as it is written, though it begin
  // as a word does: it is looked for, and is not there.
  const begins_as_a_word = await run_as(sends, ...words, "--shows", "--ref=A-1042");
  assert.equal(begins_as_a_word.code, 1, begins_as_a_word.stdout + begins_as_a_word.stderr);
  // Nobody to ask it of, and a count of rounds that is none, are not
  // told what to check.
  const of_nobody = await run_as({ WALL_CUSTOMER: OTHER }, ...words, "--shows", "A-1042");
  assert.equal(of_nobody.code, 2, of_nobody.stdout + of_nobody.stderr);
  for (const rounds of ["0", "many"]) {
    const none = await run_as(sends, `--url=${here.url}`, "--under=/orders", "--has", "/orders/17", "--rounds", rounds);
    assert.equal(none.code, 2, none.stdout + none.stderr);
  }
});

test("the README names the check of the version it is in", async () => {
  // Whoever has no JavaScript project is told to run the check of a
  // version they chose, and reads which in the version they installed.
  const { version } = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  const named = (await readFile(new URL("../README.md", import.meta.url), "utf8")).match(/site-paths@[0-9][^\s`]*/g);
  assert.deepEqual([...new Set(named)], [`site-paths@${version}`]);
});

test(
  "the package is taken with `require` as with `import`",
  { skip: !process.features.require_module && "this Node.js takes no ES module with `require`" },
  async () => {
    // A site that is written with `require` asks for the package by its
    // name. Asked in a process of its own: Node.js 22 writes a warning
    // of it.
    const asked = 'for (const name of ["site-paths", "site-paths/node", "site-paths/check"]) console.log(Object.keys(require(name)).sort().join(" "));';
    const { code, stdout, stderr } = await new Promise((ended) => {
      const directory = fileURLToPath(new URL("..", import.meta.url));
      execFile(process.execPath, ["--input-type=commonjs", "-e", asked], { cwd: directory }, (error, stdout, stderr) =>
        ended({ code: error ? error.code : 0, stdout, stderr }),
      );
    });
    assert.equal(code, 0, stderr);
    assert.deepEqual(stdout.trim().split("\n"), ["handoff plain wall", "handed walled", "alike check typed"]);
  },
);
