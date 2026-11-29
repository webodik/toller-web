// What `compare.js` says of a commit, tried on a repository made for
// the purpose: a package in a folder, a release of it that is tagged,
// and a commit after. What measures the package there writes the times
// that a file of the package holds, so each of the two is as quick as
// a test says it is.
//
//   node --test bench/compare.test.js

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const COMPARE = fileURLToPath(new URL("./compare.js", import.meta.url));

// Compares a commit whose cases take `now` with a release whose cases
// took `released`, and gives how it ended and what it wrote. With no
// times for a release, nothing is tagged.
function compared(t, released, now, ...more) {
  const top = mkdtempSync(join(tmpdir(), "compared-"));
  t.after(() => rmSync(top, { recursive: true, force: true }));
  // Whoever runs this may sign what they commit and tag: here nothing is.
  const git = (...asked) => execFileSync("git", ["-c", "user.name=nobody", "-c", "user.email=nobody@site.invalid", "-c", "commit.gpgSign=false", "-c", "tag.gpgSign=false", ...asked], { cwd: top, stdio: "pipe" });
  const committed = (times, said) => {
    writeFileSync(join(top, "package/times.json"), JSON.stringify({ cases: times }));
    git("add", ".");
    git("commit", "-q", "--allow-empty", "-m", said);
  };
  git("init", "-q");
  mkdirSync(join(top, "package/bench"), { recursive: true });
  writeFileSync(join(top, "package/bench/run.cjs"), 'console.log(require("node:fs").readFileSync("times.json", "utf8"));\n');
  committed(released ?? now, "the release");
  if (released) git("tag", "-a", "-m", "a release", "package-v1");
  committed(now, "the commit after");
  const ran = spawnSync(process.execPath, [COMPARE, "--tags", "package-v*", "--rounds", "1", ...more, "--", process.execPath, "bench/run.cjs"], { cwd: join(top, "package"), encoding: "utf8" });
  return { status: ran.status, wrote: ran.stdout + ran.stderr };
}

test("a commit that is no slower than the release passes, and one that is slower fails", (t) => {
  const quicker = compared(t, { outside: 1000, "kept out": 2000 }, { outside: 400, "kept out": 2400 });
  assert.equal(quicker.status, 0, quicker.wrote);
  assert.match(quicker.wrote, /Against package-v1/);
  const slower = compared(t, { outside: 1000, "kept out": 2000 }, { outside: 1000, "kept out": 2600 });
  assert.equal(slower.status, 1, slower.wrote);
  assert.match(slower.wrote, /kept out .* 1\.30 times {3}SLOWER/);
  assert.doesNotMatch(slower.wrote, /outside .*SLOWER/);
});

test("a difference that is too small for a site to find is no slowdown, however many times it is", (t) => {
  const within = compared(t, { outside: 100 }, { outside: 149 });
  assert.equal(within.status, 0, within.wrote);
  const beyond = compared(t, { outside: 100 }, { outside: 149 }, "--by", "20");
  assert.equal(beyond.status, 1, beyond.wrote);
});

test("a case that only one of the two was asked fails, as does a time that is none", (t) => {
  // A caller who is kept out with nothing measured would otherwise
  // look like one who is answered sooner.
  const gone = compared(t, { outside: 1000, "kept out": 2000 }, { outside: 1000 });
  assert.equal(gone.status, 1, gone.wrote);
  assert.match(gone.wrote, /kept out .*not asked {3}NOT COMPARED/);
  const added = compared(t, { outside: 1000 }, { outside: 1000, "kept out": 2000 });
  assert.equal(added.status, 1, added.wrote);
  for (const none of [0, -5, null, "quick"]) {
    const timeless = compared(t, { outside: 1000, "kept out": 2000 }, { outside: 1000, "kept out": none });
    assert.equal(timeless.status, 1, timeless.wrote);
    assert.match(timeless.wrote, /which is no time/);
  }
  const nothing = compared(t, { outside: 1000 }, {});
  assert.equal(nothing.status, 1, nothing.wrote);
  assert.match(nothing.wrote, /measured nothing/);
});

test("with no release before a commit there is nothing to compare, which fails where a release is required", (t) => {
  const first = compared(t, null, { outside: 1000 });
  assert.equal(first.status, 0, first.wrote);
  assert.match(first.wrote, /nothing to compare/);
  const required = compared(t, null, { outside: 1000 }, "--require-release");
  assert.equal(required.status, 1, required.wrote);
  assert.match(required.wrote, /nothing was compared/);
});
