#!/usr/bin/env node
// Checks from a command line whether a deployment keeps part of itself
// from whoever it does not let in (../src/check.js).
//
//   site-paths-check --url https://preview.shop.example --under /admin --has /admin/users [--has /admin/export.csv]
//
// What the staff and what an ordinary customer send is read from the
// environment, one header line each, so that it stands in no command a
// shell keeps: WALL_STAFF="cookie: session=…", WALL_CUSTOMER likewise.
// Neither is ever written out. `--customer-can /account` names a route a
// customer is answered at. `--rounds 20` says how often each path is
// asked for, and `--timing warn` or `--timing off` what a difference in
// time counts as where the way to the deployment is uneven. Each path
// is asked with HEAD and OPTIONS as well, a few times.
//
// It ends with 0 when nothing tells a route that is there from one that
// is not, with 1 when something does or the staff are kept out, and
// with 2 when it was not told what to check.

import { check } from "../src/check.js";

const told = { has: [] };
const words = process.argv.slice(2);
for (let at = 0; at < words.length; at += 2) {
  const [name, value] = [words[at], words[at + 1]];
  if (value === undefined) told.unknown = name;
  else if (name === "--url") told.url = value;
  else if (name === "--under") told.under = value;
  else if (name === "--has") told.has.push(value);
  else if (name === "--customer-can") told.customerCan = value;
  else if (name === "--rounds") told.rounds = Number(value);
  else if (name === "--timing") told.timing = value;
  else told.unknown = name;
}
if (told.unknown || !told.url || !told.under || told.has.length === 0 || !["fail", "warn", "off", undefined].includes(told.timing)) {
  console.error("site-paths-check --url <deployment> --under <start of the part that is kept> --has <a route of it that is there> ...");
  console.error("  [--customer-can <route>] [--rounds <number>] [--timing fail|warn|off]");
  console.error("  WALL_STAFF and WALL_CUSTOMER in the environment: what each sends, as one header line");
  process.exit(2);
}

const MARKS = { pass: "ok  ", fail: "FAIL", warn: "warn", note: "    " };
try {
  const found = await check({ ...told, staff: process.env.WALL_STAFF, customer: process.env.WALL_CUSTOMER });
  for (const line of found.lines) console.log(`${MARKS[line.level]}  ${line.text}`);
  console.log(found.ok ? "Nothing that was asked tells a route that is there from one that is not." : "Something tells: see the lines marked FAIL.");
  process.exit(found.ok ? 0 : 1);
} catch (error) {
  console.error(`the deployment could not be checked: ${error.message}`);
  process.exit(2);
}
