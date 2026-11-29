import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { alike, typed } from "../src/answers.js";

const KNOWN = "anna.keller@shop.example";
const NOBODY = "nobody@shop.example";
const STAFF = "ops@shop.example";
const OF_THE_STAFF = "the-staffs-own";
const SAID = "Wrong email or password";
const wrong = (email) => `email=${encodeURIComponent(email)}&password=not-theirs`;

// A small site: `handle` is given what was asked and answers it, and
// what it leaves is answered as a path the site does not have.
async function site(handle) {
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const piece of request) body += piece;
    const address = new URL(request.url, "http://site.invalid");
    const asked = { method: request.method, path: address.pathname, query: address.searchParams, form: new URLSearchParams(body), body, headers: request.headers };
    try {
      if ((await handle(asked, response)) !== false) return;
      send(response, 404, "no such page");
    } catch (error) {
      // As a framework does that shows its developer what went wrong.
      send(response, 500, `Traceback (most recent call last)\n  ${error.message}`);
    }
  });
  await new Promise((listening) => server.listen(0, "127.0.0.1", listening));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((closed) => server.close(closed)) };
}

// Each answer states how long it is, as most servers have it.
function send(response, status, text, headers = {}) {
  response.writeHead(status, { "content-length": Buffer.byteLength(text), ...headers });
  response.end(text);
}
const later = (milliseconds) => new Promise((done) => setTimeout(done, milliseconds));
const said = (found, level) => found.lines.filter((line) => line.level === level).map((line) => line.text);

// A sign-in that knows one customer and one of the staff. It says
// `of_nobody` of an address it does not know, takes `longer` over one
// it knows, shows its form `again` with the address that was typed, and
// signs the staff in where it is `for_staff`.
function sign_in({ of_nobody = SAID, longer = 0, again = false, for_staff = false } = {}) {
  return async ({ method, path, form }, response) => {
    if (method !== "POST" || path !== "/login") return false;
    const [email, password] = [form.get("email"), form.get("password")];
    const shown_again = again ? `<form><input name="email" value="${email}"></form>` : "";
    if (for_staff && email === STAFF && password === OF_THE_STAFF) return send(response, 303, "", { location: "/admin" });
    if (email !== KNOWN && email !== STAFF) return send(response, 401, `<p>${of_nobody}.</p>${shown_again}`);
    if (longer) await later(longer);
    send(response, 401, `<p>${SAID}.</p>${shown_again}`);
  };
}

test("a sign-in that says which address has an account fails, and one that answers every address alike passes", async (t) => {
  const telling = await site(sign_in({ of_nobody: "No account has this address" }));
  t.after(telling.close);
  // What an answer shows is something the form says whatever was sent:
  // here its paragraph.
  const found = await alike({ url: telling.url, at: "/login", send: [wrong(KNOWN), wrong(NOBODY)], shows: "<p>", rounds: 8, timing: "off" });
  assert.equal(found.ok, false);
  assert.deepEqual(said(found, "fail"), ["what was sent first is answered otherwise than what was sent second: 401 and 401, with another length of the body, body, content-length"]);
  // Nothing that was sent is written out.
  assert.ok(!JSON.stringify(found.lines).includes("shop.example") && !JSON.stringify(found.lines).includes("not-theirs"));

  const quiet = await site(sign_in());
  t.after(quiet.close);
  const passing = await alike({ url: quiet.url, at: "/login", send: [wrong(KNOWN), wrong(NOBODY)], shows: SAID, rounds: 8, timing: "off" });
  assert.equal(passing.ok, true, JSON.stringify(passing.lines, null, 1));
  assert.deepEqual(said(passing, "pass"), ["the 2 things sent to /login are answered alike (8 answers to each)"]);
  // And so with the same as JSON, which is sent as JSON is.
  const read = await site(({ path, body, headers }, response) => {
    if (path !== "/session" || headers["content-type"] !== "application/json") return false;
    send(response, 401, JSON.stringify({ error: JSON.parse(body).email === KNOWN ? "wrong password" : "no such account" }));
  });
  t.after(read.close);
  const as_json = (email) => JSON.stringify({ email, password: "not-theirs" });
  const json = await alike({ url: read.url, at: "/session", send: [as_json(KNOWN), as_json(NOBODY)], shows: "error", rounds: 8, timing: "off" });
  assert.ok(said(json, "fail")[0].startsWith("what was sent first is answered otherwise than what was sent second: 401 and 401"), said(json, "fail").join("\n"));
});

test("a form that is shown again with the address that was typed is not taken to tell by it", async (t) => {
  const here = await site(sign_in({ again: true }));
  t.after(here.close);
  // The two addresses are not of one length, and each answer states
  // how long it is.
  const found = await alike({ url: here.url, at: "/login", send: [wrong(KNOWN), wrong(NOBODY)], shows: SAID, rounds: 8, timing: "off" });
  assert.equal(found.ok, true, JSON.stringify(found.lines, null, 1));
});

test("a sign-in that takes longer over an address it knows fails by its time, unless time is said not to count", async (t) => {
  const slow = await site(sign_in({ longer: 6 }));
  t.after(slow.close);
  const asked = { url: slow.url, at: "/login", send: [wrong(KNOWN), wrong(NOBODY)], shows: SAID, rounds: 12 };
  const timed = await alike(asked);
  assert.equal(timed.ok, false);
  assert.ok(said(timed, "fail")[0].startsWith("the time of an answer tells what was sent first from what was sent second:"), said(timed, "fail").join("\n"));
  assert.ok(said(timed, "pass")[0].includes("answered alike"));
  assert.equal((await alike({ ...asked, timing: "off" })).ok, true);
  const warned = await alike({ ...asked, timing: "warn" });
  assert.equal(warned.ok, true);
  assert.ok(said(warned, "warn")[0].startsWith("the time of an answer tells"));
  // Of as few answers as four no difference in time can show, and none
  // is said to have been looked for.
  const few = await alike({ ...asked, rounds: 4 });
  assert.deepEqual(said(few, "warn"), ["the time of an answer is not compared: of 4 answers to each no difference can show, and of 8 it can"]);
  assert.ok(!said(few, "pass").some((line) => line.includes("time")));
});

test("the staff's own password being taken where everybody signs in fails, and its being refused as a wrong one passes", async (t) => {
  const of_the_staff = `email=${encodeURIComponent(STAFF)}&password=${OF_THE_STAFF}`;
  const open = await site(sign_in({ for_staff: true }));
  t.after(open.close);
  const found = await alike({ url: open.url, at: "/login", send: [of_the_staff, wrong(NOBODY)], shows: SAID, rounds: 8, timing: "off" });
  assert.deepEqual(said(found, "fail"), [
    "what was sent first is answered 8 of 8 times without what the form was said to show (303)",
    "what was sent first is answered otherwise than what was sent second: 303 and 401",
  ]);
  const apart = await site(sign_in());
  t.after(apart.close);
  assert.equal((await alike({ url: apart.url, at: "/login", send: [of_the_staff, wrong(KNOWN), wrong(NOBODY)], shows: SAID, rounds: 8, timing: "off" })).ok, true);
});

test("a form that is refused without the word its page hid in it is sent as a browser sends it", async (t) => {
  const words = new Map();
  let made = 0;
  const from = new Set();
  // The page gives each browser a cookie and hides a word made for it
  // in the form. Whatever is sent without the two is refused, and each
  // answer shows the form again with a word made anew.
  const page = (word) =>
    `<html><head><meta name="csrf-token" content="${word}"><script nonce="n-${word}"></script></head>` +
    `<form method="post" action="/login"><input type="hidden" name="_word" value="${word}"><input name="email"></form></html>`;
  const here = await site(({ method, path, form, headers }, response) => {
    if (path !== "/login") return false;
    const cookie = `sid=s-${(made += 1)}`;
    words.set(cookie, `w-${made}&amp;x`);
    if (method === "GET") return send(response, 200, page(words.get(cookie)), { "set-cookie": `${cookie}; Path=/; HttpOnly` });
    if (words.get(headers.cookie)?.replace("&amp;", "&") !== form.get("_word")) return send(response, 403, "Forbidden");
    from.add(`${headers.origin} ${headers.referer}`);
    send(response, 401, `<p>${form.get("email") === KNOWN ? SAID : "No account has this address"}.</p>${page(words.get(cookie))}`);
  });
  t.after(here.close);
  const asked = { url: here.url, at: "/login", send: [wrong(KNOWN), wrong(NOBODY)], shows: "<p>", rounds: 8, timing: "off" };
  const bare = await alike(asked);
  assert.deepEqual(said(bare, "fail"), ["no answer says what the form was said to show (answered 403): it is not the form that answered, and nothing was compared"]);
  const found = await alike({ ...asked, form: "/login" });
  // The form answered, and only what it says of the address differs:
  // the words made for each answer are no part of what is compared.
  assert.deepEqual(said(found, "fail"), ["what was sent first is answered otherwise than what was sent second: 401 and 401, with another length of the body, body, content-length"]);
  assert.deepEqual([...from], [`${here.url} ${here.url}/login`]);
  await assert.rejects(alike({ ...asked, form: "/account" }), /the page of the form, \/account, is answered 404/);
  await assert.rejects(alike({ ...asked, at: "/session", form: "/login" }), /the page at \/login has no form that is sent to \/session/);
});

test("an address made anew for every request finds a sign-up that says who has an account", async (t) => {
  const have = new Set([KNOWN]);
  const here = await site(({ method, path, form }, response) => {
    if (method !== "POST" || path !== "/register") return false;
    if (have.has(form.get("email"))) return send(response, 409, "<p>This address has an account.</p>");
    have.add(form.get("email"));
    send(response, 201, "<p>Look for our letter.</p>");
  });
  t.after(here.close);
  const found = await alike({ url: here.url, at: "/register", send: [wrong(KNOWN), "email={made-up}@shop.example&password=not-theirs"], shows: "<p>", rounds: 8, timing: "off" });
  assert.deepEqual(said(found, "fail"), ["what was sent first is answered otherwise than what was sent second: 409 and 201"]);
  // One address beforehand and one for each round, each another.
  assert.equal(have.size, 10);
});

test("a form that answers by sending on shows where it sends to, and tells by it where that differs", async (t) => {
  const have = new Set([KNOWN]);
  // As a sign-up does that sends whoever registered to sign in: its
  // answer has no page, and says only where to go next.
  const here = (of_an_account) =>
    site(({ method, path, form }, response) => {
      if (method !== "POST" || path !== "/register") return false;
      send(response, 303, "", { location: have.has(form.get("email")) ? of_an_account : "/login" });
    });
  const asked = { at: "/register", send: [wrong(KNOWN), "email={made-up}@shop.example&password=not-theirs"], shows: "/login", rounds: 8, timing: "off" };
  const quiet = await here("/login");
  t.after(quiet.close);
  assert.equal((await alike({ url: quiet.url, ...asked })).ok, true);
  const telling = await here("/login?has=an-account");
  t.after(telling.close);
  assert.deepEqual(said(await alike({ url: telling.url, ...asked }), "fail"), ["what was sent first is answered otherwise than what was sent second: 303 and 303, with another location"]);
});

test("what an answer hides in a form tells, where it is not the word the form's own page hid there", async (t) => {
  // As an application does that puts the account's number into the
  // form it shows again.
  const here = await site(({ path, form }, response) => {
    if (path !== "/login") return false;
    send(response, 401, `<p>${SAID}.</p><form><input type="hidden" name="account" value="${form.get("email") === KNOWN ? "4217" : "0000"}"></form>`);
  });
  t.after(here.close);
  const found = await alike({ url: here.url, at: "/login", send: [wrong(KNOWN), wrong(NOBODY)], shows: SAID, rounds: 8, timing: "off" });
  assert.deepEqual(said(found, "fail"), ["what was sent first is answered otherwise than what was sent second: 401 and 401, with another body"]);
});

test("a cookie that is set by another name tells, though what it holds is another with every answer", async (t) => {
  let made = 0;
  const here = (of_an_account) =>
    site(({ path, form }, response) => {
      if (path !== "/login") return false;
      send(response, 401, SAID, { "set-cookie": [`${form.get("email") === KNOWN ? of_an_account : "tries"}=w-${(made += 1)}; Path=/; HttpOnly`, "seen=yes; Path=/"] });
    });
  const telling = await here("tries_of_an_account");
  t.after(telling.close);
  const asked = { at: "/login", send: [wrong(KNOWN), wrong(NOBODY)], shows: SAID, rounds: 8, timing: "off" };
  const found = await alike({ url: telling.url, ...asked });
  assert.equal(said(found, "fail").length, 1);
  assert.ok(said(found, "fail")[0].includes("set-cookie tries_of_an_account") && said(found, "fail")[0].includes("set-cookie tries"), said(found, "fail")[0]);
  // Left out by its header's name, a cookie is no part of what is
  // compared, by its own name or by what it holds.
  assert.equal((await alike({ url: telling.url, ...asked, ignore: ["date", "set-cookie"] })).ok, true);
  // The same name for both, with what it holds another each time, tells
  // nothing: what it holds is left out, and that it is set is compared.
  const quiet = await here("tries");
  t.after(quiet.close);
  const passing = await alike({ url: quiet.url, ...asked });
  assert.equal(passing.ok, true, JSON.stringify(passing.lines, null, 1));
  assert.ok(said(passing, "note").includes("left out of what is compared, since nearly every answer has another: set-cookie tries (what it holds)"), said(passing, "note").join("\n"));
});

test("how a thing is answered the first time it is sent counts, where every later time is alike", async (t) => {
  // A sign-up that is sent the same free address again and again: only
  // the first time is the address free.
  const have = new Set([KNOWN]);
  const here = await site(({ path, form }, response) => {
    if (path !== "/register") return false;
    const taken = have.has(form.get("email"));
    have.add(form.get("email"));
    send(response, taken ? 409 : 201, "<p>Thank you.</p>");
  });
  t.after(here.close);
  const found = await alike({ url: here.url, at: "/register", send: [wrong(KNOWN), wrong(NOBODY)], shows: "<p>", rounds: 8, timing: "off" });
  assert.deepEqual(said(found, "fail"), ["the first time, what was sent first is answered otherwise than what was sent second: 409 and 201"]);
});

test("a letter of more than one byte in what a form says back is no difference, and a value too short to take out is said", async (t) => {
  const here = await site(({ path, form }, response) => {
    if (path !== "/login") return false;
    send(response, 401, `<p>${SAID}.</p><input name="email" value="${form.get("email")}"><input name="code" value="${form.get("code")}">`);
  });
  t.after(here.close);
  const asked = { url: here.url, at: "/login", shows: SAID, rounds: 8, timing: "off" };
  const found = await alike({ ...asked, send: ["email=j%C3%B6rg%40shop.example&code=same", "email=joerg%40shop.example&code=same"] });
  assert.equal(found.ok, true, JSON.stringify(found.lines, null, 1));
  // Two letters stand in a page for other reasons than that they were
  // sent: they are not taken out, and the answers differ by them.
  const short = await alike({ ...asked, send: ["email=anna%40shop.example&code=NO", "email=anna%40shop.example&code=VIP10"] });
  assert.deepEqual(said(short, "warn"), ["code differs by a value of fewer than 4 letters, which is not taken out of an answer that says it back: give values of 4 letters or more"]);
});

test("a body that is another with every answer is said not to be compared, and how long it is still is", async (t) => {
  let number = 1000;
  const here = (of_nobody) =>
    site(({ path, form }, response) => {
      if (path !== "/login") return false;
      send(response, 401, `${form.get("email") === KNOWN ? SAID : of_nobody}. Request ${(number += 1)}`);
    });
  const same_length = await here(SAID.replace("Wrong", "False"));
  t.after(same_length.close);
  const asked = { at: "/login", send: [wrong(KNOWN), wrong(NOBODY)], shows: "Request", rounds: 8, timing: "off" };
  const found = await alike({ url: same_length.url, ...asked });
  assert.equal(found.ok, true);
  assert.deepEqual(said(found, "warn"), ["nearly every answer has another body, though the same was sent: only how long each is was compared, and not what it says"]);
  const longer = await here("No account has this address");
  t.after(longer.close);
  assert.deepEqual(said(await alike({ url: longer.url, ...asked }), "fail"), [
    "what was sent first is answered otherwise than what was sent second: 401 and 401, with another length of the body, content-length",
  ]);
});

test("a number that every answer states tells, where it lies higher for one thing that was sent", async (t) => {
  // As the time a framework says an answer took, which is longer where
  // a password was held against one that is stored.
  const here = await site(({ path, form }, response) => {
    if (path !== "/login") return false;
    const took = (form.get("email") === KNOWN ? 80 : 2) + Math.random();
    send(response, 401, SAID, { "x-runtime": took.toFixed(6) });
  });
  t.after(here.close);
  const asked = { url: here.url, at: "/login", send: [wrong(KNOWN), wrong(NOBODY)], shows: SAID, timing: "off" };
  const found = await alike({ ...asked, rounds: 10 });
  assert.ok(said(found, "note").includes("compared as numbers, since each is made for its answer: x-runtime"));
  assert.equal(said(found, "fail").length, 1);
  assert.ok(said(found, "fail")[0].startsWith("the number in x-runtime tells what was sent first from what was sent second: 8"), said(found, "fail")[0]);
  assert.deepEqual(said(await alike({ ...asked, rounds: 3 }), "warn"), ["the numbers in x-runtime are not compared: of 3 answers to each no difference can show, and of 8 it can"]);
});

test("a deployment that counts what one address sends is said to, and what it then answers is no answer of the form", async (t) => {
  let sent = 0;
  const here = await site(({ path }, response) => {
    if (path !== "/login") return false;
    if ((sent += 1) > 6) return send(response, 429, "Too many tries");
    send(response, 401, SAID);
  });
  t.after(here.close);
  const found = await alike({ url: here.url, at: "/login", send: [wrong(KNOWN), wrong(NOBODY)], shows: SAID, rounds: 8, timing: "off" });
  assert.equal(found.ok, false);
  assert.ok(said(found, "fail").every((line) => line.includes("without what the form was said to show (429)")), said(found, "fail").join("\n"));
  assert.ok(said(found, "note").some((line) => line.startsWith("the deployment counts what is sent to it (429)")));
});

test("what is sent to be answered alike is two things or more, with something every answer of the form says", async () => {
  const asked = { url: "http://127.0.0.1:9", at: "/login", send: [wrong(KNOWN), wrong(NOBODY)], shows: SAID };
  for (const written of [
    { send: [wrong(KNOWN)] },
    { send: [wrong(KNOWN), ""] },
    { send: [wrong(KNOWN), "[1]"] },
    { send: [wrong(KNOWN), '{"email": '] },
    { shows: undefined },
    { shows: " " },
    { at: "login" },
    { url: undefined },
    { rounds: 0 },
    { form: "login" },
    { form: "/login", send: ['{"email":"a"}', '{"email":"b"}'] },
  ]) {
    await assert.rejects(alike({ ...asked, ...written }), TypeError, JSON.stringify(written));
  }
});

// A search that puts what is typed into a statement, as the catalog of
// a shop does: a quote ends the statement's text, and what follows is
// no statement.
function search({ mended = false } = {}) {
  return ({ path, query }, response) => {
    if (path !== "/search") return false;
    const text = query.get("q");
    if (typeof text !== "string") throw new Error("NoneType has no strip");
    if (!mended && text.includes("'")) throw new Error(`sqlite3.OperationalError: near "${text}": syntax error`);
    send(response, 200, JSON.stringify([]));
  };
}

test("a search that answers a quote with a fault fails, and with what the fault says of the application", async (t) => {
  const here = await site(search());
  t.after(here.close);
  const found = await typed({ url: here.url, at: "/search?q=pump&page=1" });
  assert.equal(found.ok, false);
  assert.deepEqual(said(found, "fail"), [
    "at q, a quote, nothing at all, a list and a map are each answered 500: what was sent came to something that broke",
    "at q, a quote, nothing at all, a list and a map are each answered with a traceback of Python: an answer says how the application is made",
    "at q, a quote is answered with what a database said of a statement: an answer says how the application is made",
  ]);
  // Nothing of what an answer said is written out.
  assert.ok(!JSON.stringify(found.lines).includes("OperationalError"));
});

test("a route that answers whatever is typed as it answers any text passes, and what was sent is counted", async (t) => {
  const asked_for = [];
  const here = await site((asked, response) => {
    if (asked.path !== "/search") return false;
    asked_for.push(asked.headers.host && new URL(`http://x${asked.path}`) && asked.query.toString());
    send(response, 200, JSON.stringify([]));
  });
  t.after(here.close);
  const found = await typed({ url: here.url, at: "/search?q=pump&page=1" });
  assert.equal(found.ok, true, JSON.stringify(found.lines, null, 1));
  // Eight odd texts and four ways to give a field at each place, and
  // four more where a number was.
  assert.deepEqual(said(found, "pass"), ["28 things that no visitor types, at 2 places of /search, were each answered without a fault"]);
  // One place is changed at a time, and the other is as it was given.
  assert.ok(asked_for.includes("q=%27&page=1") && asked_for.includes("q=pump&page=abc") && asked_for.includes("page=1") && asked_for.includes("q%5B%5D=pump&page=1"), asked_for.join(" "));
});

test("a part of the path in braces is typed text as well, and a number there is given letters", async (t) => {
  const here = await site(({ path }, response) => {
    const number = /^\/items\/(.+)$/.exec(path)?.[1];
    if (number === undefined) return false;
    if (!/^\d+$/.test(number)) throw new Error(`invalid input syntax for type integer: "${number}"`);
    send(response, 200, "an item");
  });
  t.after(here.close);
  const found = await typed({ url: here.url, at: "/items/{17}" });
  assert.equal(found.ok, false);
  const failed = said(found, "fail");
  assert.ok(failed[0].startsWith("at where 17 stands in the path, a quote, ") && failed[0].includes("letters where a number was") && failed[0].endsWith("are each answered 500: what was sent came to something that broke"), failed[0]);
  await assert.rejects(typed({ url: here.url, at: "/items/17" }), /names nothing that is typed/);
});

test("what is sent as JSON has each of its fields made odd, left out and made nothing", async (t) => {
  const got = [];
  const here = await site(({ method, path, body, headers }, response) => {
    if (method !== "POST" || path !== "/quotes" || headers["content-type"] !== "application/json") return false;
    const read = JSON.parse(body);
    got.push(read);
    if (read.part === null) throw new Error("NoneType has no upper");
    send(response, 201, "noted");
  });
  t.after(here.close);
  const found = await typed({ url: here.url, at: "/quotes", send: JSON.stringify({ part: "HP-40", count: 2 }) });
  assert.deepEqual(said(found, "fail"), [
    "at part, nothing in its place is answered 500: what was sent came to something that broke",
    "at part, nothing in its place is answered with a traceback of Python: an answer says how the application is made",
  ]);
  assert.ok(got.some((read) => !("part" in read) && read.count === 2) && got.some((read) => read.count === "abc" && read.part === "HP-40") && got.some((read) => Array.isArray(read.part)));
});

test("a route that is not there as it was given fails, and nothing odd is sent to it", async (t) => {
  let asked = 0;
  const here = await site(({ path }, response) => {
    asked += 1;
    if (path === "/orders") return send(response, 303, "", { location: "/login" });
    if (path !== "/search") return false;
    send(response, 200, "found nothing");
  });
  t.after(here.close);
  const found = await typed({ url: here.url, at: "/serch?q=pump" });
  assert.deepEqual(said(found, "fail"), ["as it was given, /serch is answered 404: nothing odd was sent. If the route itself answers so, say what it shows"]);
  assert.equal(asked, 1);
  // Nor to a page that sends whoever asks to sign in.
  assert.deepEqual(said(await typed({ url: here.url, at: "/orders?q=pump" }), "fail"), ["as it was given, /orders is not answered but sent on (303): nothing odd was sent"]);
  // And so with a route that answers, and not with what it was said to.
  const other = await typed({ url: here.url, at: "/search?q=pump", shows: "pump" });
  assert.deepEqual(said(other, "fail"), ["as it was given, /search is answered (200), and not with what it was said to show: nothing odd was sent"]);
  assert.equal((await typed({ url: here.url, at: "/search?q=pump", shows: "found" })).ok, true);
});

test("what was sent and not answered by the route is not counted as answered without a fault", async (t) => {
  // The route answers as it was given, and then nothing that is sent
  // comes to it: the connection ends, a count of requests answers, or
  // each is sent to sign in.
  for (const [later, failed] of [
    [(response) => response.destroy(), "at q, nothing that was sent was answered by the route: 12 not at all"],
    [(response) => send(response, 429, "Too many"), "at q, nothing that was sent was answered by the route: 12 answered 429"],
    [(response) => send(response, 302, "", { location: "/login?next=%2Fsearch" }), "at q, nothing that was sent was answered by the route: 12 sent on to /login"],
  ]) {
    let asked = 0;
    const here = await site(({ path }, response) => {
      if (path !== "/search") return false;
      if ((asked += 1) === 1) return send(response, 200, "[]");
      later(response);
    });
    const found = await typed({ url: here.url, at: "/search?q=pump" });
    await here.close();
    assert.equal(found.ok, false);
    assert.equal(said(found, "fail")[0], failed);
    assert.deepEqual(said(found, "pass"), []);
  }
  // One thing that is not answered among many that are is said, and
  // the rest are counted: eleven of twelve.
  const here = await site(({ path, query }, response) => {
    if (path !== "/search") return false;
    if ((query.get("q") ?? "").length > 1000) return send(response, 429, "Too many");
    send(response, 200, "[]");
  });
  t.after(here.close);
  const found = await typed({ url: here.url, at: "/search?q=pump" });
  assert.equal(found.ok, true, JSON.stringify(found.lines, null, 1));
  assert.deepEqual(said(found, "warn"), ["at q, five thousand letters is answered 429: the deployment counts what is sent to it, and that did not come to the route"]);
  assert.deepEqual(said(found, "pass"), ["11 things that no visitor types, at 1 place of /search, were each answered without a fault"]);
});

test("a route that stops answering as it was given before all was sent fails, whatever was answered in between", async (t) => {
  // As a session does that runs out: from then on every answer is the
  // sign-in's, and says nothing of the route.
  let asked = 0;
  const here = await site(({ path }, response) => {
    if (path !== "/search") return false;
    if ((asked += 1) > 6) return send(response, 200, "Please sign in");
    send(response, 200, "found nothing");
  });
  t.after(here.close);
  const found = await typed({ url: here.url, at: "/search?q=pump", shows: "found" });
  assert.deepEqual(said(found, "fail"), ["at the end, /search as it was given is answered (200), and not with what it was said to show: what was sent in between is not known to have come to the route"]);
});

test("a route that takes a thing once is sent an address made anew each time, and fails at the end without one", async (t) => {
  const have = new Set();
  const here = await site(({ method, path, form }, response) => {
    if (method !== "POST" || path !== "/register") return false;
    if (have.has(form.get("email"))) return send(response, 409, "This address has an account");
    have.add(form.get("email"));
    send(response, 201, "Thank you");
  });
  t.after(here.close);
  const found = await typed({ url: here.url, at: "/register", send: "email={made-up}%40shop.example&name=Anna" });
  assert.equal(found.ok, true, JSON.stringify(found.lines, null, 1));
  // The same address every time is taken the first time alone: at the
  // end the route no longer answers as it was given.
  assert.deepEqual(said(await typed({ url: here.url, at: "/register", send: "email=anna%40shop.example&name=Anna" }), "fail").at(-1), "at the end, /register as it was given is answered 409, and 201 at first: what was sent in between is not known to have come to the route");
});

test("a form that answers by sending on shows where it sends to, and is asked what it shows", async (t) => {
  const here = await site(({ method, path, form }, response) => {
    if (path === "/profile") return send(response, 302, "", { location: "/login" });
    if (method !== "POST" || path !== "/register") return false;
    if (form.get("name") === null) throw new Error("NoneType has no strip");
    send(response, 303, "", { location: "/welcome" });
  });
  t.after(here.close);
  // Sent to sign in whatever is sent: nothing comes to the route.
  assert.deepEqual(said(await typed({ url: here.url, at: "/profile", send: "bio=hello" }), "fail"), [
    "as it was given, /profile is not answered but sent on (302): nothing odd was sent. If the route itself answers so, say what it shows",
  ]);
  const found = await typed({ url: here.url, at: "/register", send: "name=anna", shows: "/welcome" });
  assert.deepEqual(said(found, "fail"), [
    "at name, nothing at all, a list and a map are each answered 500: what was sent came to something that broke",
    "at name, nothing at all, a list and a map are each answered with a traceback of Python: an answer says how the application is made",
  ]);
});

test("a fault's words in an answer that is no fault by its status fail, and words the page says whatever is typed do not", async (t) => {
  const here = await site(({ path, query }, response) => {
    if (path === "/docs") return send(response, 200, "How to read a Traceback (most recent call last) in Python");
    if (path !== "/search") return false;
    const warned = (query.get("q") ?? "").includes("\\") ? "<b>Warning</b>: preg_match(): No ending delimiter in <b>/srv/shop/search.php</b> on line <b>12</b>" : "";
    send(response, 200, `${warned}<ul></ul>`);
  });
  t.after(here.close);
  assert.deepEqual(said(await typed({ url: here.url, at: "/search?q=pump" }), "fail"), [
    "at q, a backslash is answered with a fault of PHP with its file and line: an answer says how the application is made",
  ]);
  assert.equal((await typed({ url: here.url, at: "/docs?q=pump" })).ok, true);
  // What a database says of a value it cannot read, and the lines a
  // fault of PHP went through, in answers that are no fault's status.
  const other = await site(({ path, query }, response) => {
    if (path === "/items") return send(response, 400, /^\d+$/.test(query.get("id") ?? "") ? "ok" : `ERROR: invalid input syntax for type integer: "${query.get("id")}"`);
    if (path !== "/page") return false;
    send(response, 200, (query.get("q") ?? "").includes("'") ? "PDOException in search.php\nStack trace:\n#0 /srv/shop/search.php(12): PDO->query()" : "<ul></ul>");
  });
  t.after(other.close);
  assert.deepEqual(said(await typed({ url: other.url, at: "/items?id=17", shows: "ok" }), "fail").map((line) => line.split(": ")[0].split(" answered with ")[1]), ["what a database said of a statement"]);
  assert.deepEqual(said(await typed({ url: other.url, at: "/page?q=pump" }), "fail"), ["at q, a quote is answered with the lines a fault of PHP went through: an answer says how the application is made"]);
});

test("a form's fields are typed text, sent as a browser sends the form, and a connection that ends is said to", async (t) => {
  let word = 0;
  const here = await site(({ method, path, form, headers }, response) => {
    if (path !== "/contact") return false;
    if (method === "GET") return send(response, 200, `<form action="/contact" method="post"><input type="hidden" name="_word" value="w-${(word += 1)}"><input name="text"></form>`, { "set-cookie": `sid=s-${word}` });
    if (form.get("_word") !== `w-${headers.cookie?.slice(6)}`) return send(response, 403, "Forbidden");
    if (form.get("text")?.length > 1000) return response.destroy();
    send(response, 200, "Thank you");
  });
  t.after(here.close);
  assert.deepEqual(said(await typed({ url: here.url, at: "/contact", send: "text=hello" }), "fail"), ["as it was given, /contact is answered 403: nothing odd was sent. If the route itself answers so, say what it shows"]);
  const found = await typed({ url: here.url, at: "/contact", send: "text=hello", form: "/contact", shows: "Thank you" });
  assert.equal(found.ok, true, JSON.stringify(found.lines, null, 1));
  assert.deepEqual(said(found, "warn"), ["at text, five thousand letters is not answered at all: the connection ended"]);
});

const COMMAND = fileURLToPath(new URL("../bin/check.js", import.meta.url));
function command(words, environment = {}) {
  return new Promise((done) => {
    execFile(process.execPath, [COMMAND, ...words], { env: { ...process.env, ...environment } }, (error, out, err) => done({ code: error ? error.code : 0, out, err }));
  });
}

test("the command checks what is sent to a form and what is typed at a route, and reads what holds a password from the environment", async (t) => {
  const here = await site(async (asked, response) => (await sign_in({ for_staff: true })(asked, response)) !== false || search()(asked, response));
  t.after(here.close);
  const form = ["--url", here.url, "--alike", "/login", "--send", wrong(KNOWN), "--send", wrong(NOBODY), "--shows", SAID, "--rounds", "8", "--timing", "off"];
  const passed = await command(form);
  assert.equal(passed.code, 0, passed.out + passed.err);
  assert.ok(passed.out.includes("ok    the 2 things sent to /login are answered alike") && passed.out.endsWith("What was sent is answered alike: nothing that was asked tells one thing from another.\n"), passed.out);
  // The staff's own password stands in no command: it is named by a
  // variable of the environment, and written out nowhere.
  const staff = await command([...form.slice(0, 4), "--send-from", "AS_THE_STAFF", ...form.slice(6)], { AS_THE_STAFF: `email=${encodeURIComponent(STAFF)}&password=${OF_THE_STAFF}` });
  assert.equal(staff.code, 1, staff.out + staff.err);
  assert.ok(staff.out.includes("FAIL  what was sent first is answered otherwise than what was sent second: 303 and 401") && !staff.out.includes(OF_THE_STAFF), staff.out);
  assert.ok(staff.out.includes("Not answered alike: see the lines marked FAIL. Where the form answered, whoever sends as this did is told one thing from another by how it is answered."), staff.out);
  // A route that takes typed text, in the same command or alone.
  const both = await command([...form, "--typed", "/search?q=pump"]);
  assert.equal(both.code, 1);
  assert.ok(both.out.includes("ok    the 2 things sent to /login") && both.out.includes("FAIL  at q, a quote, nothing at all, a list and a map are each answered 500"), both.out);
  assert.ok(both.out.endsWith("See the lines marked FAIL. Where a fault shows, whoever sends as this did learns what breaks the application, and from an answer that says so, how it is made. Where what was sent did not come to the route, nothing was checked.\n"), both.out);
  // What is sent belongs to the form or the route named before it, and
  // a variable that is not set is nothing to send.
  for (const words of [["--url", here.url, "--send", "a=1"], ["--url", here.url, "--alike", "/login", "--send", "a=1"], ["--url", here.url, "--alike", "/login", "--send", "a=1", "--send-from", "NOT_SET_ANYWHERE", "--shows", SAID], ["--url", here.url]]) {
    const refused = await command(words);
    assert.equal(refused.code, 2, words.join(" "));
  }
  const help = await command(["--help"]);
  assert.ok(help.out.includes("--alike <the path a form is sent to>") && help.out.includes("--typed <a path that takes typed text>"), help.out);
});
