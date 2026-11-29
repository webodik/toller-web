// What whoever runs this package is told, and how it ends.
//
//   node --test test/check.test.js

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const COMMAND = fileURLToPath(new URL("../bin/check.js", import.meta.url));

test("it says where the check is, and never ends as a check that passed", () => {
  // Asked as the check itself is asked: a step of a site's tests that
  // runs this by mistake has to fail.
  const ran = spawnSync(process.execPath, [COMMAND, "--url", "https://staging.shop.internal", "--under", "/admin", "--has", "/admin/reports"], { encoding: "utf8" });
  assert.equal(ran.status, 2);
  assert.equal(ran.stdout, "");
  assert.match(ran.stderr, /this package checks nothing/);
  assert.match(ran.stderr, /npx -p site-paths site-paths-check /);
});
