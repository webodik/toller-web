// Checks what a route that anybody may call tells by its answers.
//
// A route for everybody has to answer, so it cannot be kept as a
// private one is. What it answers may still say more than was meant. A
// sign-in that answers an address with an account otherwise than one
// without has said who the site's customers are, and one that takes
// the password of the staff has said that whoever guesses it is let
// in. A search that answers a quote with a fault has said that what is
// typed there comes to something that breaks. Two things are asked of
// a deployment here, from outside and with no account:
//
//   alike   whether the things sent to one form are answered alike: in
//           what is answered, in how often each answer comes, and in
//           how long it takes
//   typed   whether text that no visitor types is answered with a
//           fault, at a route that takes typed text
//
// Each returns what it found: `ok`, and `lines` to show, each with a
// `level` of "pass", "fail", "warn" or "note". Nothing that was sent is
// ever written out, and nothing of an answer but its status: a body may
// hold a password, and an answer what is one caller's own.
//
// What is sent is a form's body as a browser sends it (`a=1&b=2`), or
// JSON where it begins as JSON does. With `form`, the page the form is
// on, each thing is sent as a browser would send that form: with the
// cookies the page set, with the fields the page hid in the form, and
// with where it was sent from. A framework that makes a word for each
// form and refuses whatever is sent without it answers nothing else.
//
// Neither says more than it asked. `alike` compares what it was
// answered, and sees nothing of what an answer goes on to do: whether a
// cookie that was set opens anything is asked by the check of a part,
// with that cookie. `typed` counts what the route answered. What was
// sent and not answered by the route, since a count of requests
// answered in its place or the connection ended, is said and is no
// pass.

import { CERTAIN, MILLISECONDS_APART, SHARES_APART, apart, can_lie_apart, digest, headers_of, made_for_each_answer, made_up, median, shares_apart, value_of } from "./measure.js";
import { without_slashes_at_the_end } from "./shared.js";

// Where a body holds this, nine letters stand that are made anew for
// every request: an address that has no account yet, each time.
const MADE_UP = "{made-up}";
// A value shorter than this is not taken out of an answer: so few
// letters stand in a page for other reasons than that they were sent.
const SHORTEST_TAKEN_OUT = 4;

const ORDER = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth"];
const nth = (at) => ORDER[at] ?? `${at + 1}th`;
const listed = (names) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
const statuses = (answers) => [...new Set(answers.map((answer) => answer.status))].join(" and ");
const begins_as_json = (body) => /^\s*[{[]/.test(body);

// The fields of what is sent, each with its value as it was written:
// a form's, or those at the top of JSON.
function fields_of(body) {
  if (!begins_as_json(body)) return fields_of_a_form(body);
  let read;
  try {
    read = JSON.parse(body);
  } catch {
    throw new TypeError("what is sent begins as JSON does, and is not JSON");
  }
  if (read === null || typeof read !== "object" || Array.isArray(read)) throw new TypeError("what is sent as JSON is a map of fields");
  return Object.entries(read);
}

function fields_of_a_form(written) {
  return written
    .split("&")
    .filter((pair) => pair !== "")
    .map((pair) => (pair.includes("=") ? [pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1)] : [pair, ""]));
}

// What a field of a form says, as the site reads it.
function read_of_a_form(written) {
  try {
    return decodeURIComponent(written.replaceAll("+", " "));
  } catch {
    return written;
  }
}

const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
// What a page wrote of a value, as a browser reads it.
function read_of_a_page(written) {
  return written
    .replace(/&#x([0-9a-f]+);/gi, (_all, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&#(\d+);/g, (_all, code) => String.fromCodePoint(Number(code)))
    .replace(/&(amp|lt|gt|quot|apos);/g, (_all, name) => NAMED[name]);
}
const written_in_a_page = (value) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

function attribute(tag, name) {
  const found = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
  return found ? read_of_a_page(found[1] ?? found[2] ?? found[3]) : undefined;
}

const VALUE = /\svalue\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/i;
// A page without what it makes for one answer and for no other, which
// says nothing of what was sent: the word the form's own page hid in
// the form, by the names of the fields it hid there (`of_the_page`),
// the word a framework's script reads for the forms it sends, and the
// word a browser is given for the page's scripts. Whatever else an
// answer hides in a form is compared as it is: an application may put
// what it knows of an account there.
function without_what_is_made_for_one_answer(text, of_the_page) {
  return text
    .replace(/<input\b[^>]*>/gi, (tag) => (attribute(tag, "type")?.toLowerCase() === "hidden" && of_the_page.has(attribute(tag, "name")) ? tag.replace(VALUE, "") : tag))
    .replace(/<meta\b[^>]*>/gi, (tag) => (/^_?(?:csrf|xsrf)/i.test(attribute(tag, "name") ?? "") ? "" : tag))
    .replace(/\snonce\s*=\s*(?:"[^"]*"|'[^']*')/gi, "");
}

// What a browser sends with a form beside what was typed into it: the
// cookies the form's page set, and the fields the page hid in the form.
async function of_the_form(fetch, base, form, at) {
  const page = await fetch(base + form, { redirect: "manual" });
  const text = await page.text();
  if (page.status !== 200) throw new Error(`the page of the form, ${form}, is answered ${page.status}`);
  const sent_to = new URL(base + at).pathname;
  const forms = [...text.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/gi)];
  const found = forms.find(([, tag]) => new URL(attribute(tag, "action") ?? "", base + form).pathname === sent_to);
  if (!found) throw new Error(`the page at ${form} has no form that is sent to ${sent_to}`);
  const hidden = [...found[2].matchAll(/<input\b[^>]*>/gi)]
    .map(([tag]) => tag)
    .filter((tag) => attribute(tag, "type")?.toLowerCase() === "hidden" && attribute(tag, "name"))
    .map((tag) => [attribute(tag, "name"), attribute(tag, "value") ?? ""]);
  const cookie = page.headers
    .getSetCookie()
    .map((line) => line.split(";")[0])
    .join("; ");
  return { cookie, hidden };
}

// One thing sent to a route as a browser sends a form, or as a script
// sends JSON: what is asked with, beside the body, and the names of the
// fields the form's page hid in the form.
async function sending(fetch, base, at, body, form) {
  const headers = { "content-type": begins_as_json(body) ? "application/json" : "application/x-www-form-urlencoded" };
  if (!form) return { request: { headers, body }, of_the_page: new Set() };
  const { cookie, hidden } = await of_the_form(fetch, base, form, at);
  const named = new Set(fields_of(body).map(([name]) => read_of_a_form(name)));
  const carried = hidden.filter(([name]) => !named.has(name)).map(([name, value]) => `${encodeURIComponent(name)}=${encodeURIComponent(value)}`);
  if (cookie) headers.cookie = cookie;
  headers.origin = new URL(base).origin;
  headers.referer = base + form;
  return { request: { headers, body: [...carried, body].filter((part) => part !== "").join("&") }, of_the_page: new Set(hidden.map(([name]) => name)) };
}

function settings_of(url, at, form, bodies) {
  if (!url || typeof at !== "string" || !at.startsWith("/")) throw new TypeError("the check needs the deployment and the path that is sent to");
  if (form !== undefined && (typeof form !== "string" || !form.startsWith("/"))) throw new TypeError("the page a form is on is a path of the deployment");
  for (const body of bodies) {
    if (typeof body !== "string" || body.trim() === "") throw new TypeError("what is sent is a form's body or JSON, and not nothing");
    if (form !== undefined && begins_as_json(body)) throw new TypeError("a page's form is sent as a form is, and not as JSON");
    fields_of(body);
  }
  return without_slashes_at_the_end(url);
}

export async function alike({ url, at, send, shows, form, rounds = 20, timing = "fail", ignore = ["date"], fetch = globalThis.fetch }) {
  if (!Array.isArray(send) || send.length < 2) throw new TypeError("two things or more are sent, to be answered alike");
  const base = settings_of(url, at, form, send);
  // An answer of the form itself says something whatever was sent, in
  // its page or in where it sends on to: a deployment that refuses
  // everything, or has no such route, answers everything alike as well.
  if (typeof shows !== "string" || shows.trim() === "") throw new TypeError("what the form's answer shows is needed: something it says whatever was sent");
  if (!Number.isInteger(rounds) || rounds < 1) throw new TypeError("how often each thing is sent is a whole number above nought");
  const lines = [];
  const say = (level, text) => lines.push({ level, text });
  const dropped = new Set(ignore.map((name) => name.toLowerCase()));
  // The fields that are not the same in all that is sent: what an
  // answer says back of them is the sender's own doing, as a form that
  // is shown again with the address that was typed, and is taken out
  // before answers are compared.
  const written = send.map((body) => new Map(fields_of(body)));
  const differing = new Set(
    [...new Set(written.flatMap((fields) => [...fields.keys()]))].filter(
      (name) => written.some((fields) => fields.get(name) !== written[0].get(name)) || written.some((fields) => String(fields.get(name)).includes(MADE_UP)),
    ),
  );

  async function ask(which) {
    const body = send[which].replaceAll(MADE_UP, made_up());
    const typed_in = fields_of(body)
      .filter(([name]) => differing.has(name))
      .map(([, value]) => (begins_as_json(body) ? String(value) : read_of_a_form(value)))
      .filter((value) => value.length >= SHORTEST_TAKEN_OUT);
    const said_back = [...new Set(typed_in.flatMap((value) => [value, written_in_a_page(value), encodeURIComponent(value)]))].sort((a, b) => b.length - a.length);
    const without = (text) => said_back.reduce((rest, value) => rest.replaceAll(value, ""), text);
    const { request, of_the_page } = await sending(fetch, base, at, body, form);
    const began = performance.now();
    const answer = await fetch(base + at, { method: "POST", redirect: "manual", ...request });
    const bytes = await answer.arrayBuffer();
    const took = performance.now() - began;
    const text = new TextDecoder().decode(bytes);
    const rest = without(without_what_is_made_for_one_answer(text, of_the_page));
    const kept = new TextEncoder().encode(rest);
    // The length an answer states is less by what was taken out of it,
    // in bytes: a letter may be more than one.
    const taken_out = new TextEncoder().encode(text).byteLength - kept.byteLength;
    const headers = headers_of(answer, dropped).map(([name, value]) => [name, name === "content-length" ? String(Number(value) - taken_out) : without(value)]);
    // A form that answers by sending on has no page, and shows where
    // it sends to.
    const shown = text.includes(shows) || (answer.headers.get("location") ?? "").includes(shows);
    return { status: answer.status, headers, length: rest.length, body: await digest(kept), took, shown };
  }

  say("note", `${base}${at}: ${send.length} things sent, ${rounds} times each`);
  // A value of few letters is not taken out of an answer, and an
  // answer that says it back differs by it.
  for (const name of differing) {
    const values = written.map((fields) => fields.get(name)).filter((value) => value !== undefined && !String(value).includes(MADE_UP));
    if (values.some((value) => read_of_a_form(String(value)).length < SHORTEST_TAKEN_OUT)) {
      say("warn", `${name} differs by a value of fewer than ${SHORTEST_TAKEN_OUT} letters, which is not taken out of an answer that says it back: give values of ${SHORTEST_TAKEN_OUT} letters or more`);
    }
  }
  // Each once beforehand, so that no answer whose time is compared is
  // the first on its connection. What these are answered is kept: a
  // deployment may answer a thing otherwise the first time it is sent.
  const at_first = [];
  for (const which of send.keys()) at_first.push(await ask(which));
  const seen = send.map(() => []);
  const in_no_order = () => [...send.keys()].sort(() => Math.random() - 0.5);
  for (let round = 0; round < rounds; round += 1) {
    for (const which of in_no_order()) seen[which].push(await ask(which));
  }

  // Where no answer says what the form says, something else answered:
  // a refusal of whatever is sent without the form's own word, a count
  // of what one address sends, or no such route.
  if ([...at_first, ...seen.flat()].every((answer) => !answer.shown)) {
    say("fail", `no answer says what the form was said to show (answered ${statuses(seen.flat())}): it is not the form that answered, and nothing was compared`);
    return { ok: false, lines };
  }
  for (const [which, answers] of seen.entries()) {
    const others = answers.filter((answer) => !answer.shown);
    if (others.length > 0) say("fail", `what was sent ${nth(which)} is answered ${others.length} of ${answers.length} times without what the form was said to show (${statuses(others)})`);
  }
  if (seen.flat().some((answer) => answer.status === 429)) {
    say("note", "the deployment counts what is sent to it (429): send less often with fewer rounds, or have it not count the address the check runs at");
  }

  const { numbers, always_new } = made_for_each_answer(seen, dropped);
  if (numbers.size > 0) say("note", `compared as numbers, since each is made for its answer: ${[...numbers].join(", ")}`);
  if (always_new.size > 0) say("note", `left out of what is compared, since nearly every answer has another: ${[...always_new].join(", ")}`);
  // A body that is another with nearly every answer to the same thing
  // holds something made for each answer, and cannot be compared as it
  // is. How long it is still can, and that the rest was not is said as
  // a warning: what the answers say may tell all the same.
  const body_is_always_new = seen.every((answers) => {
    const bodies = new Set(answers.map((answer) => answer.body)).size;
    return bodies === answers.length || (answers.length >= 4 && bodies > answers.length / 2);
  });
  if (body_is_always_new) say("warn", "nearly every answer has another body, though the same was sent: only how long each is was compared, and not what it says");
  // What an answer is compared by: its status, how long its body is,
  // the body, and each of its headers.
  const parts = (answer) =>
    new Map([
      ["status", String(answer.status)],
      ["length of the body", String(answer.length)],
      ...(body_is_always_new ? [] : [["body", answer.body]]),
      ...answer.headers.filter(([name]) => !dropped.has(name) && !always_new.has(name) && !numbers.has(name)),
    ]);
  const as_written = (answer) => [...parts(answer)].map(([name, value]) => `${name}: ${value}`).join("; ");
  const differ_in = (one, other) => {
    const [a, b] = [one.map(parts), other.map(parts)];
    return [...new Set([...a, ...b].flatMap((answer) => [...answer.keys()]))].filter((name) => {
      const values = (answers) => answers.map((answer) => answer.get(name) ?? "");
      return name !== "status" && shares_apart(values(a), values(b)) > SHARES_APART;
    });
  };
  const pairs = [...send.keys()].flatMap((one) => [...send.keys()].filter((other) => other > one).map((other) => [one, other]));
  const few = !can_lie_apart(rounds, rounds);
  let enough = rounds;
  while (!can_lie_apart(enough, enough)) enough += 1;
  const not_compared = (what) => say("warn", `${what} not compared: of ${rounds} answers to each no difference can show, and of ${enough} it can`);
  if (few && numbers.size > 0) not_compared(`the numbers in ${[...numbers].join(", ")} are`);

  let same = true;
  for (const [one, other] of pairs) {
    const [first, second] = [seen[one], seen[other]];
    if (shares_apart(first.map(as_written), second.map(as_written)) > SHARES_APART) {
      same = false;
      const how = statuses(first) === statuses(second) ? `, with ${differ_in(first, second).length > 0 ? `another ${differ_in(first, second).join(", ")}` : "each answer in another share"}` : "";
      say("fail", `what was sent ${nth(one)} is answered otherwise than what was sent ${nth(other)}: ${statuses(first)} and ${statuses(second)}${how}`);
    } else if (at_first[one].status !== at_first[other].status) {
      // Alike from the second time on, and not the first: so is an
      // address answered that was free until it was sent once.
      same = false;
      say("fail", `the first time, what was sent ${nth(one)} is answered otherwise than what was sent ${nth(other)}: ${at_first[one].status} and ${at_first[other].status}`);
    }
    for (const name of few ? [] : numbers) {
      const of_it = (answers) => answers.map((answer) => Number(value_of(name)(answer)));
      const lie = apart(of_it(first), of_it(second));
      if (Math.abs(lie) <= CERTAIN) continue;
      // Chance gives as much once in a thousand times, and an answer
      // may hold many numbers. The two are sent anew, and the number
      // tells where it lies as far to the same side again.
      const anew = new Map([[one, []], [other, []]]);
      for (let round = 0; round < rounds; round += 1) {
        for (const which of [one, other].sort(() => Math.random() - 0.5)) anew.get(which).push(await ask(which));
      }
      const [first_anew, second_anew] = [of_it(anew.get(one)), of_it(anew.get(other))];
      const lie_anew = apart(first_anew, second_anew);
      if (Math.abs(lie_anew) > CERTAIN && Math.sign(lie_anew) === Math.sign(lie)) {
        same = false;
        say("fail", `the number in ${name} tells what was sent ${nth(one)} from what was sent ${nth(other)}: ${median(first_anew)} and ${median(second_anew)}`);
      }
    }
  }
  if (same) say("pass", `the ${send.length} things sent to ${at} are answered alike (${rounds} answers to each)`);

  if (timing !== "off" && few) not_compared("the time of an answer is");
  if (timing !== "off" && !few) {
    let told = false;
    let widest = 0;
    let unseen = MILLISECONDS_APART;
    for (const [one, other] of pairs) {
      const [first, second] = [seen[one], seen[other]].map((answers) => answers.map((answer) => answer.took));
      const [fast, slow] = [median(first), median(second)];
      widest = Math.max(widest, Math.abs(fast - slow));
      // How far apart the two would have to lie to show in as many
      // answers as these, given how much they vary.
      const sorted = [...first, ...second].sort((a, b) => a - b);
      const spread = (sorted[Math.floor(sorted.length * 0.75)] - sorted[Math.floor(sorted.length * 0.25)]) / 1.349;
      unseen = Math.max(unseen, CERTAIN * 1.2533 * spread * Math.sqrt(1 / first.length + 1 / second.length));
      if (Math.abs(apart(first, second)) > CERTAIN && Math.abs(fast - slow) > MILLISECONDS_APART) {
        told = true;
        say(timing === "warn" ? "warn" : "fail", `the time of an answer tells what was sent ${nth(one)} from what was sent ${nth(other)}: ${fast.toFixed(2)} ms and ${slow.toFixed(2)} ms`);
      }
    }
    if (!told) {
      say("pass", `the time of an answer does not tell the things sent apart: at most ${widest.toFixed(2)} ms between them; less than about ${unseen.toFixed(2)} ms would not have shown in this many answers`);
    }
  }
  return { ok: lines.every((line) => line.level !== "fail"), lines };
}

// Text that no visitor types, and that what reads typed text may break
// on: each by its name, as it stands in an address or a form (`raw`),
// and as a value of JSON where it can be one.
const ODD = [
  { name: "a quote", raw: "%27", value: "'" },
  { name: "a double quote", raw: "%22", value: '"' },
  { name: "a backslash", raw: "%5C", value: "\\" },
  { name: "a byte of nought", raw: "%00", value: "\u0000" },
  { name: "bytes that are no text", raw: "%FF%FE", value: "\ud800" },
  { name: "a percent sign that begins nothing", raw: "%zz" },
  { name: "five thousand letters", raw: "a".repeat(5000), value: "a".repeat(5000) },
  { name: "a letter of four bytes", raw: "%F0%9F%98%80", value: "\u{1f600}" },
];
const ODD_FOR_A_NUMBER = [
  { name: "letters where a number was", raw: "abc", value: "abc" },
  { name: "a number too large to count with", raw: "99999999999999999999", value: 99999999999999999999 },
  { name: "a number below nought", raw: "-1", value: -1 },
  { name: "a number that is not whole", raw: "1.5", value: 1.5 },
];
// What a fault says of the application when it is answered with the
// fault's own words: each by what it is, and never by what it says.
const MARKS = [
  ["a traceback of Python", /Traceback \(most recent call last\)/],
  ["the lines a fault of JavaScript went through", /(?:\n|\\n)\s+at [^\n]{1,200}:\d+:\d+/],
  ["the lines a fault of Java went through", /\bat [\w.$]+\([\w$]+\.java:\d+\)/],
  ["a fault of PHP with its file and line", /\b(?:Fatal error|Warning|Notice|Parse error)\b[^\n]{0,300}\bon line\b/],
  ["the lines a fault of Ruby went through", /\.rb:\d+:in [`']/],
  ["a panic of Go", /goroutine \d+ \[running\]/],
  ["a panic of Rust", /\bpanicked at\b/],
  ["the lines a fault of .NET went through", /\bat [\w.<>]+\([^)\n]*\) in [^\n]+:line \d+/],
  ["the lines a fault of PHP went through", /Stack trace:\s*#0 /],
  ["what a database said of a statement", /SQLSTATE\[|syntax error at or near|invalid input syntax for type|error in your SQL syntax|unterminated quoted string|near "[^"\n]*": syntax error|ORA-\d{5}|Unclosed quotation mark|\bPG::\w+|sqlite3?\.\w*Error|SQLITE_ERROR/],
  ["a framework's page for its developer", /DEBUG = True|Werkzeug Debugger|Action Controller: Exception caught/],
];

const is_a_number = (written) => String(written).trim() !== "" && Number.isFinite(Number(written));

export async function typed({ url, at, send, form, shows, fetch = globalThis.fetch }) {
  const base = settings_of(url, at, form, send === undefined ? [] : [send]);
  if (shows !== undefined && (typeof shows !== "string" || shows.trim() === "")) throw new TypeError("what the route shows was said to be nothing");
  const lines = [];
  const say = (level, text) => lines.push({ level, text });
  const [path, query = ""] = [at.split("?")[0], at.includes("?") ? at.slice(at.indexOf("?") + 1) : undefined];
  // What is typed: each part of the path that stands in braces, each
  // field of the address, and each field of what is sent.
  const in_path = [...path.matchAll(/\{([^{}]*)\}/g)].map((found) => found[1]);
  const in_query = fields_of_a_form(query);
  const json = send !== undefined && begins_as_json(send);
  const in_body = send === undefined ? [] : fields_of(send);
  const places = [
    ...in_path.map((sample, at_part) => ({ where: "path", at: at_part, sample, name: `where ${sample} stands in the path` })),
    ...in_query.map(([name, sample], at_field) => ({ where: "query", at: at_field, sample, name })),
    ...in_body.map(([name, sample], at_field) => ({ where: "body", at: at_field, sample, name })),
  ];
  if (places.length === 0) throw new TypeError(`${at} names nothing that is typed: a field of the address, a part of the path in braces, or a field of what is sent`);

  // The request with one place changed: `put` says what stands there in
  // place of what was given, as a list of fields where it is a field.
  const fields = (given, place, put, where) => given.flatMap(([name, value], at_field) => (place?.where === where && place.at === at_field ? put(name, value) : [[name, value]]));
  const as_a_form = (pairs) => pairs.map(([name, value]) => `${name}=${value}`).join("&");
  function request_with(place, put) {
    let part = -1;
    const address = path.replace(/\{([^{}]*)\}/g, (_all, sample) => ((part += 1), place?.where === "path" && place.at === part ? put("", sample)[0][1] : sample));
    const asked = as_a_form(fields(in_query, place, put, "query"));
    const body = send === undefined ? undefined : json ? JSON.stringify(Object.fromEntries(fields(in_body, place, put, "body"))) : as_a_form(fields(in_body, place, put, "body"));
    return { address: address + (asked === "" ? "" : `?${asked}`), body };
  }
  const plain = path.replace(/[{}]/g, "");
  const without_what_follows = (address) => address.split(/[?#]/)[0];
  async function ask(place, put) {
    const { address, body: written } = request_with(place, put);
    // A route that takes a thing once is sent another each time.
    const body = written?.replaceAll(MADE_UP, made_up());
    // The form is looked for by the path as it was given: the path
    // that is asked may be the odd one.
    const request = body === undefined ? { method: "GET" } : { method: "POST", ...(await sending(fetch, base, plain, body, form)).request };
    try {
      const answer = await fetch(base + address, { redirect: "manual", ...request });
      const text = await answer.text();
      const location = answer.headers.get("location") ?? "";
      return { status: answer.status, text, location, marks: MARKS.filter(([, mark]) => mark.test(text)).map(([name]) => name) };
    } catch {
      // What ends a connection in place of answering is no answer, and
      // is said as such.
      return { status: null, text: "", location: "", marks: [] };
    }
  }
  // What a route shows is in its page, or in where it sends on to.
  const shown = (answer) => answer.text.includes(shows) || answer.location.includes(shows);
  const sends_on = (answer) => answer.status >= 300 && answer.status < 400;
  // The path an answer sends on to, without what follows it: the
  // address of a sign-in may hold what is one caller's own.
  const sent_to = (answer) => new URL(without_what_follows(answer.location), base + plain).pathname;

  say("note", `${base}${plain}: text that no visitor types, at ${places.length} place${places.length === 1 ? "" : "s"}`);
  // As it was given, the route answers as itself. A path that is not
  // there, a site that refuses whatever is sent without its form's own
  // word, and one that sends whoever is not signed in to sign in,
  // answer everything alike and with no fault. So an answer that is a
  // refusal, or that sends on, counts as the route's own only where it
  // was said what the route shows. And whoever asks for a page and is
  // sent to another was not answered by that page at all.
  const given = await ask(null, null);
  const asked_for = send === undefined;
  const unsaid = shows === undefined && given.status >= 300 && given.status < 500 && !(asked_for && sends_on(given));
  if (given.status === null || given.status >= 500 || unsaid || (asked_for && sends_on(given))) {
    const answered = given.status === null ? "not answered at all" : sends_on(given) ? `not answered but sent on (${given.status})` : `answered ${given.status}`;
    say("fail", `as it was given, ${plain} is ${answered}: nothing odd was sent${unsaid ? ". If the route itself answers so, say what it shows" : ""}`);
    return { ok: false, lines };
  }
  if (shows !== undefined && !shown(given)) {
    say("fail", `as it was given, ${plain} is answered (${given.status}), and not with what it was said to show: nothing odd was sent`);
    return { ok: false, lines };
  }
  // Where an answer of the route's own may send on to: where it sent as
  // it was given, to itself, and to the page of its form, as a form
  // does that is shown again with what was wrong in it.
  const own = new Set([plain, ...(form === undefined ? [] : [form]), ...(sends_on(given) ? [sent_to(given)] : [])]);

  // What each thing that was sent came to, by its place: a fault, a
  // fault's own words, or no answer of the route's.
  const found = new Map();
  const note_of = (key, what) => found.set(key, [...(found.get(key) ?? []), what]);
  const answered_at = new Map(places.map((place) => [place.name, 0]));
  for (const place of places) {
    const number = is_a_number(place.sample);
    const odd = [...ODD, ...(number ? ODD_FOR_A_NUMBER : [])]
      .filter((one) => !json || place.where !== "body" || "value" in one)
      .map((one) => [one.name, (name) => [[name, json && place.where === "body" ? one.value : one.raw]]]);
    if (place.where !== "path") {
      odd.push(["nothing at all", () => []]);
      if (json && place.where === "body") {
        odd.push(["nothing in its place", (name) => [[name, null]]], ["a list", (name) => [[name, [place.sample]]]], ["a map", (name) => [[name, { [made_up(3)]: place.sample }]]]);
        if (!number) odd.push(["a number where text was", (name) => [[name, 5]]]);
      } else {
        odd.push(["the same twice", (name, value) => [[name, value], [name, value]]], ["a list", (name, value) => [[`${name}[]`, value]]], ["a map", (name, value) => [[`${name}[${made_up(3)}]`, value]]]);
      }
    }
    for (const [what, put] of odd) {
      const answer = await ask(place, put);
      // A count of what one address sends answers in the route's
      // place, and so does whatever sends a request on to an address
      // the route does not send to as it was given: neither says
      // anything of what the route does with what was sent.
      if (answer.status === null) note_of(`${place.name}\nnot at all`, what);
      else if (answer.status === 429 && given.status !== 429) note_of(`${place.name}\nanswered 429`, what);
      else if (sends_on(answer) && !own.has(sent_to(answer))) note_of(`${place.name}\nsent on to ${sent_to(answer)}`, what);
      else {
        answered_at.set(place.name, answered_at.get(place.name) + 1);
        if (answer.status >= 500) note_of(`${place.name}\n${answer.status}`, what);
      }
      // What the answer to the route as it was given says as well is
      // the page's own, and no fault's.
      for (const mark of answer.marks.filter((one) => !given.marks.includes(one))) note_of(`${place.name}\n\n${mark}`, what);
    }
  }
  const each = (things) => (things.length > 1 ? "are each" : "is");
  for (const place of places) {
    const of_it = [...found].filter(([key]) => key.startsWith(`${place.name}\n`)).map(([key, things]) => [...key.split("\n").slice(1), things]);
    // What is noted of a thing is how it was answered, or a fault's
    // words by their kind after an empty place.
    const elsewhere = of_it.filter((one) => one.length === 2 && !/^\d+$/.test(one[0]));
    if (answered_at.get(place.name) === 0) {
      // Nothing came to the route there, and nothing was checked.
      say("fail", `at ${place.name}, nothing that was sent was answered by the route: ${elsewhere.map(([how, things]) => `${things.length} ${how}`).join(", ")}`);
    } else {
      for (const [how, things] of elsewhere) {
        if (how === "not at all") say("warn", `at ${place.name}, ${listed(things)} ${each(things)} not answered at all: the connection ended`);
        else if (how === "answered 429") say("warn", `at ${place.name}, ${listed(things)} ${each(things)} answered 429: the deployment counts what is sent to it, and that did not come to the route`);
        else say("warn", `at ${place.name}, ${listed(things)} ${each(things)} ${how}, where the route as it was given does not send: that may be no answer of the route's`);
      }
    }
    for (const [status, things] of of_it.filter((one) => one.length === 2 && /^\d+$/.test(one[0]))) {
      say("fail", `at ${place.name}, ${listed(things)} ${each(things)} answered ${status}: what was sent came to something that broke`);
    }
    for (const [, mark, things] of of_it.filter((one) => one.length === 3)) {
      say("fail", `at ${place.name}, ${listed(things)} ${each(things)} answered with ${mark}: an answer says how the application is made`);
    }
  }
  // At the end the route is asked as it was given once more. A session
  // that ran out on the way, or a count that began to answer in the
  // route's place, shows here: what was sent since then came to
  // something else.
  const again = await ask(null, null);
  if (shows !== undefined ? !shown(again) : again.status !== given.status) {
    const now = again.status === null ? "not answered at all" : shows !== undefined ? `answered (${again.status}), and not with what it was said to show` : `answered ${again.status}, and ${given.status} at first`;
    say("fail", `at the end, ${plain} as it was given is ${now}: what was sent in between is not known to have come to the route`);
  }
  const answered = [...answered_at.values()].reduce((sum, count) => sum + count, 0);
  if (lines.every((line) => line.level !== "fail")) say("pass", `${answered} things that no visitor types, at ${places.length} place${places.length === 1 ? "" : "s"} of ${plain}, were each answered without a fault`);
  return { ok: lines.every((line) => line.level !== "fail"), lines };
}
