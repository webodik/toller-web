import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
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
  await assert.rejects(check({ url: slow.url, under: "/admin", has: ["/elsewhere"] }), TypeError);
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


// The command, run as a developer runs it: how it ended and what it wrote.
const COMMAND = fileURLToPath(new URL("../bin/check.js", import.meta.url));
const run = (...words) =>
  new Promise((ended) => {
    execFile(process.execPath, [COMMAND, ...words], (error, stdout, stderr) => ended({ code: error ? error.code : 0, stdout, stderr }));
  });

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
    assert.deepEqual(stdout.trim().split("\n"), ["handoff plain wall", "handed walled", "check"]);
  },
);
