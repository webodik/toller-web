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
// `--has-not /orders/990` names a path of the part that is not there, to
// hold the routes of its folder against in place of made-up names: a
// record's number is held against a number that no record has. It may
// be given more than once. `--shows A-1042` says something the route
// named before it says when its answer is the one that was meant; it is
// never written out.
//
// `--ignore x-request-id` leaves a header out of what is compared, and
// may be given more than once. A word and its value may be written as
// one, `--rounds=20`; what follows a word is its value as it is
// written.
//
// It ends with 0 when nothing tells a route that is there from one that
// is not, with 1 when something does or the staff are kept out, and
// with 2 when it was not told what to check. `--help` says how it is
// used.

import { check } from "../src/check.js";

const USAGE = [
  "site-paths-check --url <deployment> --under <start of the part that is kept> --has <a route of it that is there> ...",
  "  [--has-not <a name of it that is not there> ...] [--shows <what the route before it says>]",
  "  [--customer-can <route>] [--rounds <number>] [--timing fail|warn|off] [--ignore <header> ...]",
  "  WALL_STAFF and WALL_CUSTOMER in the environment: what each sends, as one header line",
].join("\n");

const words = process.argv.slice(2);
if (words.includes("--help") || words.includes("-h")) {
  console.log(USAGE);
  process.exit(0);
}

const told = { has: [], hasNot: [], shows: {} };
const ignore = [];
for (let at = 0; at < words.length; at += 1) {
  // `--name=value` is the name and its value. What follows a name is
  // its value as it is written, though it begin as a name does.
  const word = words[at];
  const cut = word.startsWith("--") ? word.indexOf("=") : -1;
  const [name, value] = cut === -1 ? [word, words[(at += 1)]] : [word.slice(0, cut), word.slice(cut + 1)];
  if (value === undefined) told.unknown = name;
  else if (name === "--url") told.url = value;
  else if (name === "--under") told.under = value;
  else if (name === "--has") told.has.push(value);
  else if (name === "--has-not") told.hasNot.push(value);
  // What is shown is said of the route named before it.
  else if (name === "--shows" && told.has.length > 0) told.shows[told.has.at(-1)] = value;
  else if (name === "--customer-can") told.customerCan = value;
  else if (name === "--rounds") told.rounds = Number(value);
  else if (name === "--timing") told.timing = value;
  else if (name === "--ignore") ignore.push(value);
  else told.unknown = name;
}
const rounds_are_none = told.rounds !== undefined && !(Number.isInteger(told.rounds) && told.rounds >= 1);
if (told.unknown || !told.url || !told.under || told.has.length === 0 || rounds_are_none || !["fail", "warn", "off", undefined].includes(told.timing)) {
  console.error(USAGE);
  process.exit(2);
}
// The time an answer was made is never compared; what was named is left
// out beside it.
if (ignore.length > 0) told.ignore = ["date", ...ignore];

const MARKS = { pass: "ok  ", fail: "FAIL", warn: "warn", note: "    " };
try {
  const found = await check({ ...told, staff: process.env.WALL_STAFF, customer: process.env.WALL_CUSTOMER });
  for (const line of found.lines) console.log(`${MARKS[line.level]}  ${line.text}`);
  console.log(
    found.ok
      ? "Nothing that was asked tells a route that is there from one that is not."
      : "Something tells: see the lines marked FAIL. Whoever asks as this did can learn which routes the part has without signing in.",
  );
  process.exit(found.ok ? 0 : 1);
} catch (error) {
  console.error(`the deployment could not be checked: ${error.message}`);
  process.exit(2);
}
