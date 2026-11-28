// What stands at the address a site was given, for the tests: it gives
// the list of paths, answers the ones it is told to, however they are
// spelled, and writes down every request that reached it.

import { createServer } from "node:http";
import { plain } from "../src/handoff.js";

export async function elsewhere(paths, answers = {}) {
  const came = [];
  // `slow` is how many milliseconds it takes over each answer but the list.
  const state = { paths, down: false, lists: 0, slow: 0 };
  const server = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const seen = {
      method: request.method,
      url: request.url,
      headers: request.headers,
      body: Buffer.concat(chunks).toString(),
    };
    if (state.down) {
      response.statusCode = 503;
      return response.end();
    }
    if (request.url === "/_edge/v1/paths") {
      state.lists += 1;
      response.setHeader("content-type", "application/json");
      return response.end(JSON.stringify({ paths: state.paths }));
    }
    came.push(seen);
    if (state.slow > 0) await new Promise((later) => setTimeout(later, state.slow));
    const path = plain(request.url.split("?")[0]);
    const answer = answers[path] ?? { status: 404, body: "Not found\n" };
    response.statusCode = answer.status;
    for (const [name, value] of Object.entries(answer.headers ?? {})) response.setHeader(name, value);
    response.end(answer.body ?? "");
  });
  await new Promise((listening) => server.listen(0, "127.0.0.1", listening));
  return {
    host: `http://127.0.0.1:${server.address().port}`,
    came,
    state,
    close: () => new Promise((closed) => server.close(closed)),
  };
}

// The list a site with the usual paths has.
export const LIST = [
  { path: "/.env", match: "exact", model: false, trail: false },
  { path: "/.git/", match: "prefix", model: false, trail: false },
  { path: "/internal/ops/", match: "prefix", model: false, trail: true },
  { path: "/llm/", match: "prefix", model: true, trail: false },
];
