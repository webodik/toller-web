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
// Two more things are asked of routes that anybody may call
// (../src/answers.js), with the first or without it:
//
//   site-paths-check --url … --alike /login --send 'email=anna@shop.example&password=x' \
//       --send 'email=nobody@shop.example&password=x' --shows 'Wrong email or password'
//   site-paths-check --url … --typed '/search?q=pump'
//
// `--alike` names the path a form is sent to, and each `--send` after
// it one thing that is sent there: all are to be answered alike. What
// holds a password is named by a variable of the environment,
// `--send-from AS_THE_STAFF`, so that it stands in no command. `--shows`
// after it says something the form answers whatever was sent, and
// `--form /login` the page the form is on, where a site refuses what
// is sent without what that page set and hid. `--typed` names a path
// that takes typed text, with a field of its address, a part of its
// path in braces (`/items/{17}`), or a `--send` after it whose fields
// are typed: each is sent text that no visitor types.
//
// It ends with 0 when nothing tells a route that is there from one that
// is not, nothing that was sent is told from another, and nothing that
// was typed is answered with a fault; with 1 when something does or the
// staff are kept out; and with 2 when it was not told what to check.
// `--help` says how it is used.

import { alike, typed } from "../src/answers.js";
import { check } from "../src/check.js";

const USAGE = [
  "site-paths-check --url <deployment> --under <start of the part that is kept> --has <a route of it that is there> ...",
  "  [--has-not <a name of it that is not there> ...] [--shows <what the route before it says>]",
  "  [--customer-can <route>] [--rounds <number>] [--timing fail|warn|off] [--ignore <header> ...]",
  "  WALL_STAFF and WALL_CUSTOMER in the environment: what each sends, as one header line",
  "site-paths-check --url <deployment> --alike <the path a form is sent to> --send <what is sent> --send <what else is sent> ...",
  "  --shows <what the form says whatever is sent> [--send-from <a variable of the environment that holds what is sent>]",
  "  [--form <the page the form is on>] [--rounds <number>] [--timing fail|warn|off] [--ignore <header> ...]",
  "site-paths-check --url <deployment> --typed <a path that takes typed text> [--send <what is sent>]",
  "  [--form <the page the form is on>] [--shows <what the route says as it is given>]",
].join("\n");

const words = process.argv.slice(2);
if (words.includes("--help") || words.includes("-h")) {
  console.log(USAGE);
  process.exit(0);
}

const told = { has: [], hasNot: [], shows: {} };
const ignore = [];
// What is sent to a form to be answered alike, and the routes that take
// typed text. What is sent, what is shown and the page of a form are
// said of the one of these that was named before them.
const forms = [];
const routes = [];
let before = null;
for (let at = 0; at < words.length; at += 1) {
  // `--name=value` is the name and its value. What follows a name is
  // its value as it is written, though it begin as a name does.
  const word = words[at];
  const cut = word.startsWith("--") ? word.indexOf("=") : -1;
  const [name, value] = cut === -1 ? [word, words[(at += 1)]] : [word.slice(0, cut), word.slice(cut + 1)];
  if (value === undefined) told.unknown = name;
  else if (name === "--url") told.url = value;
  else if (name === "--under") told.under = value;
  else if (name === "--has") (before = null), told.has.push(value);
  else if (name === "--has-not") told.hasNot.push(value);
  else if (name === "--alike") forms.push((before = { at: value, send: [] }));
  else if (name === "--typed") routes.push((before = { at: value }));
  // A variable that is not set holds nothing to send.
  else if (name === "--send-from" && before && process.env[value] !== undefined) sent(before, process.env[value]);
  else if (name === "--send" && before) sent(before, value);
  else if (name === "--form" && before) before.form = value;
  else if (name === "--shows" && before) before.shows = value;
  // What is shown is said of the route named before it.
  else if (name === "--shows" && told.has.length > 0) told.shows[told.has.at(-1)] = value;
  else if (name === "--customer-can") told.customerCan = value;
  else if (name === "--rounds") told.rounds = Number(value);
  else if (name === "--timing") told.timing = value;
  else if (name === "--ignore") ignore.push(value);
  else told.unknown = name;
}
// To a form many things are sent, and to a route that takes typed text
// one, whose fields are typed.
function sent(to, what) {
  if (Array.isArray(to.send)) to.send.push(what);
  else if (to.send === undefined) to.send = what;
  else told.unknown = "--send";
}
const rounds_are_none = told.rounds !== undefined && !(Number.isInteger(told.rounds) && told.rounds >= 1);
// A part that is kept is named with a route of it, or not at all where
// a form or a route that takes typed text is.
const a_part = told.under !== undefined || told.has.length > 0 || told.hasNot.length > 0 || told.customerCan !== undefined;
const nothing_to_check = a_part ? !told.under || told.has.length === 0 : forms.length + routes.length === 0;
if (told.unknown || !told.url || nothing_to_check || rounds_are_none || !["fail", "warn", "off", undefined].includes(told.timing)) {
  console.error(USAGE);
  process.exit(2);
}
// The time an answer was made is never compared; what was named is left
// out beside it.
if (ignore.length > 0) told.ignore = ["date", ...ignore];
const { url, rounds, timing } = told;
const compared = { url, ...(rounds === undefined ? {} : { rounds }), ...(timing === undefined ? {} : { timing }), ...(told.ignore ? { ignore: told.ignore } : {}) };

const MARKS = { pass: "ok  ", fail: "FAIL", warn: "warn", note: "    " };
const shown = (found) => {
  for (const line of found.lines) console.log(`${MARKS[line.level]}  ${line.text}`);
  return found.ok;
};
try {
  // What each kind of check ends by saying, where it was asked for.
  const said = [];
  if (a_part) {
    const ok = shown(await check({ ...told, staff: process.env.WALL_STAFF, customer: process.env.WALL_CUSTOMER }));
    said.push([
      ok,
      "Nothing that was asked tells a route that is there from one that is not.",
      "Something tells: see the lines marked FAIL. Whoever asks as this did can learn which routes the part has without signing in.",
    ]);
  }
  if (forms.length > 0) {
    let ok = true;
    for (const form of forms) ok = shown(await alike({ ...compared, ...form })) && ok;
    said.push([
      ok,
      "What was sent is answered alike: nothing that was asked tells one thing from another.",
      "Not answered alike: see the lines marked FAIL. Where the form answered, whoever sends as this did is told one thing from another by how it is answered.",
    ]);
  }
  if (routes.length > 0) {
    let ok = true;
    for (const route of routes) ok = shown(await typed({ url, ...route })) && ok;
    said.push([
      ok,
      "Nothing that was typed was answered with a fault.",
      "See the lines marked FAIL. Where a fault shows, whoever sends as this did learns what breaks the application, and from an answer that says so, how it is made. Where what was sent did not come to the route, nothing was checked.",
    ]);
  }
  for (const [ok, passed, failed] of said) console.log(ok ? passed : failed);
  process.exit(said.every(([ok]) => ok) ? 0 : 1);
} catch (error) {
  console.error(`the deployment could not be checked: ${error.message}`);
  process.exit(2);
}
