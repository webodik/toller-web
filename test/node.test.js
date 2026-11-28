import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { handed, walled } from "../src/node.js";
import { LIST, elsewhere } from "./elsewhere.js";

// A site on Node's own server with the hand-off before it. The site
// says what it was asked and what body it read.
async function site(settings) {
  const paths = handed(settings);
  const server = createServer((request, response) =>
    paths(request, response, async () => {
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      response.setHeader("x-powered-by", "the site");
      response.end(`site ${request.method} ${request.url} ${Buffer.concat(chunks).toString()}`);
    }),
  );
  await new Promise((listening) => server.listen(0, "127.0.0.1", listening));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((closed) => server.close(closed)) };
}

test("a site on Node's own server hands its paths over and answers everything else itself", async (t) => {
  const there = await elsewhere(LIST, {
    "/.env": { status: 200, body: "APP_ENV=production\n", headers: { "content-type": "text/plain", etag: '"e1"' } },
    "/internal/ops/v1/exports": { status: 202, body: "{}", headers: { "retry-after": "20" } },
    "/llm/v1/chat/completions": { status: 200, body: '{"ok":true}' },
  });
  t.after(there.close);
  const here = await site({ host: there.host, key: "k" });
  t.after(here.close);

  const file = await fetch(`${here.url}/.env`);
  assert.equal(file.status, 200);
  assert.equal(file.headers.get("etag"), '"e1"');
  assert.equal(file.headers.get("x-powered-by"), null);
  assert.equal(await file.text(), "APP_ENV=production\n");
  // The visitor is the connection's other end.
  assert.equal(there.came.at(-1).headers["x-client-address"], "127.0.0.1");

  const waiting = await fetch(`${here.url}/internal/ops/v1/exports`, { method: "POST" });
  assert.equal(waiting.status, 202);
  assert.equal(waiting.headers.get("retry-after"), "20");

  const used = await fetch(`${here.url}/llm/v1/chat/completions`, {
    method: "POST",
    headers: { authorization: "Bearer sk-from-a-lure-file", "content-type": "application/json" },
    body: '{"messages":[]}',
  });
  assert.equal(await used.text(), '{"ok":true}');
  assert.equal(there.came.at(-1).body, '{"messages":[]}');

  // What is the site's is answered by the site, with the body it was
  // sent: nobody read it on the way.
  const form = await fetch(`${here.url}/contact`, { method: "POST", body: "name=Ada" });
  assert.equal(await form.text(), "site POST /contact name=Ada");
  assert.equal((await (await fetch(`${here.url}/.git/HEAD`)).text()), "site GET /.git/HEAD ", "no answer there is the site's to give");
});

test("behind a proxy the visitor is who the proxy names, where the owner says a proxy stands there", async (t) => {
  const there = await elsewhere(LIST, { "/.env": { status: 200 } });
  t.after(there.close);
  const here = await site({ host: there.host, key: "k", behind: "x-real-ip" });
  t.after(here.close);
  await fetch(`${here.url}/.env`, { headers: { "x-real-ip": "198.51.100.9", "x-forwarded-for": "192.0.2.66" } });
  assert.equal(there.came.at(-1).headers["x-client-address"], "198.51.100.9");
  // Without the proxy's word there is no visitor to name, and the
  // request is the site's.
  assert.equal(await (await fetch(`${here.url}/.env`)).text(), "site GET /.env ");
});

test("a wall on Node's own server decides with the server's request and answers as the site does", async (t) => {
  const there = await elsewhere([{ path: "/admin/", match: "prefix", model: false, trail: false, answers: false }]);
  t.after(there.close);
  // The site's own way of saying who is signed in, and its own page for
  // a path it does not have.
  const allow = (request) => request.headers["x-signed-in-as"] === "staff";
  const missing = (request, response) => {
    response.statusCode = 404;
    response.setHeader("x-powered-by", "the site");
    response.end("no such page");
  };
  const here = await site({ host: there.host, key: "k", walls: [{ under: "/admin", allow, missing }] });
  t.after(here.close);

  const stranger = await fetch(`${here.url}/admin/users`);
  assert.equal(stranger.status, 404);
  assert.equal(stranger.headers.get("x-powered-by"), "the site");
  assert.equal(await stranger.text(), "no such page");
  const staff = await fetch(`${here.url}/admin/users`, { headers: { "x-signed-in-as": "staff" } });
  assert.equal(await staff.text(), "site GET /admin/users ");
  // The owner is told of the one who was kept out, and of nobody else:
  // that somebody asked in the part, and not what for.
  await new Promise((later) => setTimeout(later, 50));
  assert.deepEqual(there.came.map((sent) => sent.url), ["/admin/"]);

  // A wall by itself, with no address to hand anything over to and no
  // page of the site's: a bare answer that nothing is there.
  const keep = walled({ under: "/admin", allow });
  const server = createServer((request, response) => keep(request, response, () => response.end("the site")));
  await new Promise((listening) => server.listen(0, "127.0.0.1", listening));
  t.after(() => new Promise((closed) => server.close(closed)));
  const alone = `http://127.0.0.1:${server.address().port}`;
  const bare = await fetch(`${alone}/admin/users`);
  assert.equal(bare.status, 404);
  assert.equal(bare.headers.get("cache-control"), "private, no-store");
  assert.equal(await (await fetch(`${alone}/admin/users`, { headers: { "x-signed-in-as": "staff" } })).text(), "the site");
  assert.equal(await (await fetch(`${alone}/`)).text(), "the site");
});
