// Checks whether a deployment keeps part of itself from whoever it does
// not let in.
//
// A site may have routes that only some callers are to know of: the
// staff's, an operator's, a preview. Whether such a route is there
// should not show to anybody else. This asks a deployment as each kind
// of caller would, for routes the part has and for names it has not,
// many times and in no order, and says whether anything tells the two
// apart: what is answered, how often each answer comes, and how long it
// takes. Each route is held against made-up names of its own shape, so
// that one route among many that tells is not lost among the rest. A
// caller the site knows must be answered, and not sent to sign in. And
// the staff are asked again after everybody else, since a cache between
// that kept another caller's answer would give it to them. It needs no
// account anywhere and nothing but the deployment's
// address, so it can run wherever the site's own tests run.
//
//   url       the deployment
//   under     the start of the part that is kept
//   has       routes of that part that the deployment has
//   hasNot    names of that part that the deployment does not have, to
//             hold the routes in their folder against in place of
//             made-up names. A made-up name does not do beside a record:
//             an order's number is held against a number that no order
//             has, and only the site's owner knows one
//   shows     for a route in `has`, something its answer says when it
//             is the answer that was meant, and no other answer says: a
//             caller who is let in and answered without it, at first or
//             after others have asked, was answered with something
//             else, and a caller who is kept out and answered with it
//             was given it. It needs `staff`, and is never written out
//   staff     what a caller who is let in sends, as one header line
//             ("cookie: session=…"). Left out, nobody is asked as staff
//   customer  what an ordinary signed-in caller sends, likewise
//   customerCan  a route such a caller is to be answered at, as the check
//             that the header is a customer's
//   rounds    how often each path is asked for by each caller
//   also      methods a path is asked with beside GET, a few times
//             each: ones that change nothing (HEAD and OPTIONS, when
//             left out). What answers those often stands before
//             everything else of a site, and may know its routes
//   timing    "fail" when the time of an answer tells (so when left
//             out), "warn" where the way to the deployment is too
//             uneven to hold a run to it, "off"
//   ignore    names of headers that are no part of the comparison
//   fetch     how to ask (the platform's own, when left out)
//
// Returns what it found: `ok`, and `lines` to show, each with a `level`
// of "pass", "fail", "warn" or "note".
//
// A site's page for a path it does not have may itself differ from
// path to path: it may name the path that was asked for, or carry a tag
// made from its text. That says nothing of which routes there are. So
// the path is taken out of an answer before it is compared, and two
// made-up names are asked for beside each route: what differs between
// those two, which the site has neither of, is left out and said to be.
//
// What it cannot see: a difference in time smaller than a fifth of a
// millisecond in as many answers as it asked for, which whoever asks
// thousands of times may still measure; and what a caller could learn
// from anything it did not fetch.

import { without_slashes_at_the_end } from "./shared.js";

const LETTERS = "abcdefghijklmnopqrstuvwxyz";
// What a site gives to whoever asks, beside its pages: what it tells
// crawlers, and where frameworks publish the list of an interface's
// routes unless they are told not to.
const PUBLISHED = ["/robots.txt", "/sitemap.xml", "/openapi.json", "/swagger.json", "/v3/api-docs"];
// How far the shares of the answers to two groups of paths may lie
// apart before the answers tell the groups apart: half the summed
// difference of the shares, where nought is alike and one is nothing in
// common.
const SHARES_APART = 0.25;
// And how far apart two names the part does not have must be answered,
// by the same measure, for what differs to be the path's own doing.
const OF_THE_PATH = 0.9;
// A difference in time counts when it is one that chance gives less
// than once in a thousand runs and is more than this many milliseconds.
const CERTAIN = 3.29;
const MILLISECONDS_APART = 0.2;
const MOST_SCRIPTS = 20;

function made_up(length = 9) {
  let word = "";
  for (let at = 0; at < length; at += 1) word += LETTERS[Math.floor(Math.random() * LETTERS.length)];
  return word;
}

// A name the part does not have, in the shape of one it has: as deep,
// and with the same ending.
function beside(path) {
  const at = path.lastIndexOf("/");
  return `${path.slice(0, at + 1)}${made_up()}${ending_of(path.slice(at + 1))}`;
}

// The ending of a name: from the first of its dots that only letters,
// digits and dots follow, where something does follow it. It is found
// from the end, in one pass: a regular expression for it reads a run of
// dots that is not an ending again from every dot in it.
function ending_of(name) {
  let from = name.length;
  while (from > 0 && /[a-z0-9.]/i.test(name[from - 1])) from -= 1;
  const dot = name.indexOf(".", from);
  return dot >= 0 && dot < name.length - 1 ? name.slice(dot) : "";
}

function header_of(line, what) {
  if (line === undefined) return null;
  const at = line.indexOf(":");
  if (at < 1) throw new TypeError(`what ${what} sends is one header line, a name, a colon and a value`);
  return [line.slice(0, at).trim().toLowerCase(), line.slice(at + 1).trim()];
}

async function digest(bytes) {
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

// Whether what a header says is a number and nothing else.
function is_a_number(value) {
  return value !== undefined && value.trim() !== "" && Number.isFinite(Number(value));
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

// How surely the values of one group lie above or below those of
// another: the rank-sum of the two, as a number of standard deviations
// from what chance gives.
function apart(one, other) {
  const ranked = [...one.map((value) => [value, 0]), ...other.map((value) => [value, 1])].sort((a, b) => a[0] - b[0]);
  let sum = 0;
  for (let at = 0; at < ranked.length; ) {
    let end = at;
    while (end < ranked.length && ranked[end][0] === ranked[at][0]) end += 1;
    const rank = (at + 1 + end) / 2;
    for (let tied = at; tied < end; tied += 1) if (ranked[tied][1] === 0) sum += rank;
    at = end;
  }
  const [n, m] = [one.length, other.length];
  const expected = (n * (n + m + 1)) / 2;
  const spread = Math.sqrt((n * m * (n + m + 1)) / 12);
  return spread === 0 ? 0 : (sum - expected) / spread;
}

// Half the summed difference between the shares that each answer has
// among two groups of answers.
function shares_apart(one, other) {
  const count = (answers) => {
    const counted = new Map();
    for (const answer of answers) counted.set(answer, (counted.get(answer) ?? 0) + 1 / answers.length);
    return counted;
  };
  const [a, b] = [count(one), count(other)];
  let sum = 0;
  for (const answer of new Set([...a.keys(), ...b.keys()])) sum += Math.abs((a.get(answer) ?? 0) - (b.get(answer) ?? 0));
  return sum / 2;
}

export async function check({
  url,
  under,
  has,
  hasNot = [],
  shows = {},
  staff,
  customer,
  customerCan,
  rounds = 20,
  also = ["HEAD", "OPTIONS"],
  timing = "fail",
  ignore = ["date"],
  fetch = globalThis.fetch,
}) {
  if (!url || !under || !Array.isArray(has) || has.length === 0) {
    throw new TypeError("the check needs the deployment, the start of the part that is kept, and a route of it that is there");
  }
  const base = without_slashes_at_the_end(url);
  const start = without_slashes_at_the_end(under);
  for (const path of [...has, ...hasNot]) {
    if (path !== start && !path.startsWith(start + "/")) throw new TypeError(`${path} is not under ${under}`);
  }
  // A name stands beside the routes of its own folder.
  const folder = (path) => path.slice(0, path.lastIndexOf("/") + 1);
  for (const name of hasNot) {
    if (has.includes(name)) throw new TypeError(`${name} is named as there and as not there`);
    if (!has.some((path) => folder(path) === folder(name))) throw new TypeError(`${name} stands beside no route that was named as there`);
  }
  for (const [path, words] of Object.entries(shows)) {
    if (!has.includes(path)) throw new TypeError(`what ${path} shows was said, and it was not named as there`);
    // No words are in every answer.
    if (typeof words !== "string" || words.trim() === "") throw new TypeError(`what ${path} shows was said to be nothing`);
  }
  // With no round nothing is asked, and nothing found says nothing.
  if (!Number.isInteger(rounds) || rounds < 1) throw new TypeError("how often each path is asked for is a whole number above nought");
  const lines = [];
  const say = (level, text) => lines.push({ level, text });
  const callers = [["a stranger", null]];
  const as_customer = header_of(customer, "a customer");
  if (as_customer) callers.push(["a customer", as_customer]);
  const as_staff = header_of(staff, "the staff");
  // What a route shows is looked for in what a caller who is let in is
  // answered: with nobody to ask as, nothing would be looked for.
  if (Object.keys(shows).length > 0 && !as_staff) {
    throw new TypeError("what a route shows is asked of a caller who is let in, and none was named");
  }
  const dropped = new Set(ignore.map((name) => name.toLowerCase()));

  // How many letters of each path's answer to GET are the path itself,
  // said back: by so much the length an answer states is the path's.
  const said_back = new Map();
  // One request: what was answered first, with nothing followed, and
  // how long it took to have all of it. The body is kept with the path
  // taken out of it, and whether it says what the path was said to show.
  async function ask(path, header, method = "GET") {
    const began = performance.now();
    const answer = await fetch(base + path, { method, redirect: "manual", headers: header ? { [header[0]]: header[1] } : {} });
    const bytes = await answer.arrayBuffer();
    const took = performance.now() - began;
    const text = new TextDecoder().decode(bytes);
    const without = text.replaceAll(path, "");
    if (method === "GET") said_back.set(path, text.length - without.length);
    const body = `${without.length} letters ${await digest(new TextEncoder().encode(without))}`;
    const shown = shows[path] === undefined ? undefined : text.includes(shows[path]);
    return { path, status: answer.status, headers: [...answer.headers], body, took, shown };
  }

  say("note", `${base}: what is under ${under}, asked ${rounds} times a path`);

  // A caller the site knows is answered, and not sent elsewhere: being
  // sent to a sign-in page is no answer, and says that what the caller
  // sends has run out or was never taken.
  function answered(who, path, answer, sends, kept_out) {
    if (answer.status >= 200 && answer.status < 300) {
      say("pass", `${who} answered at ${path} (${answer.status})`);
      return true;
    }
    // Where to, without what follows the path: the address of a
    // sign-in may hold what is one caller's own, and what the check
    // writes may be read by more than the owner.
    const to = answer.headers.find(([name]) => name === "location")?.[1].split(/[?#]/)[0];
    if (answer.status >= 300 && answer.status < 400) {
      say("fail", `${who} not answered at ${path} but sent to ${to ?? "another address"} (${answer.status}): what ${sends} is not taken`);
    } else {
      say("fail", `${kept_out}: answered ${answer.status}`);
    }
    return false;
  }
  // An answer that says a cache between may keep it would be given to
  // whoever asks next.
  const kept_by_a_cache = (answer) => {
    const said = answer.headers.find(([name]) => name === "cache-control")?.[1] ?? "";
    return /(^|[\s,])(public|s-maxage=)/i.test(said) ? said : null;
  };
  const warned_of = new Set();
  function warn_once(text) {
    if (!warned_of.has(text)) say("warn", text);
    warned_of.add(text);
  }

  // The staff are not kept out, and a customer is a customer.
  const staff_at = new Set();
  if (as_staff) {
    for (const path of has) {
      const answer = await ask(path, as_staff);
      // An answer is not the route's own for being one: where it was
      // said what the route shows, an answer without it is another.
      if (answer.status >= 200 && answer.status < 300 && answer.shown === false) {
        say("fail", `the staff are answered at ${path} (${answer.status}), and not with what it was said to show: it is another answer than the one that was meant`);
      } else if (answered("the staff are", path, answer, "the staff send", `the staff are kept out of ${path}`)) {
        staff_at.add(path);
        if (answer.shown) say("pass", `what the staff are answered at ${path} shows what it was said to`);
      }
      const cached = kept_by_a_cache(answer);
      if (cached) warn_once(`what the staff are answered at ${path} says that a cache between may keep it (cache-control: ${cached}): it would be given to whoever asks next`);
    }
  } else {
    say("note", "nobody was asked as staff: that the staff are let in is not checked");
  }
  if (as_customer && customerCan) {
    const answer = await ask(customerCan, as_customer);
    answered("a customer is", customerCan, answer, "a customer sends", `what a customer sends is not taken at ${customerCan}`);
  } else if (as_customer) {
    // A session that has run out makes a stranger of a customer.
    say("warn", "a customer was named and no route that a customer is answered at: nothing shows that what a customer sends is taken");
  }

  // Beside each route, names of its shape that are not there: the ones
  // that were given for its folder, and two made-up ones where none was.
  const siblings = has.map((path) => {
    const given = [...new Set(hasNot.filter((name) => folder(name) === folder(path)))];
    return given.length > 0 ? given : [beside(path), beside(path)];
  });
  for (const [at, names] of siblings.entries()) {
    if (names.length === 1) {
      say("note", `one name that is not there was given beside ${has[at]}: with a second, what differs from one such name to another is left out of what is compared`);
    }
  }
  const absent = [...new Set(siblings.flat())];
  // A path the site does not have, next to the part and not in it: a
  // site may answer for what is missing in one folder otherwise than in
  // another, and that would say nothing of the part.
  const elsewhere = `${start.slice(0, start.lastIndexOf("/"))}/${made_up(12)}`;
  for (const [who, header] of callers) {
    const paths = [...has.map((path) => [path, "there"]), ...absent.map((path) => [path, "not there"]), [elsewhere, "elsewhere"]];
    // Each path once beforehand, so that no answer below is the first
    // on its connection.
    for (const [path] of paths) await ask(path, header);
    const seen = new Map(paths.map(([path]) => [path, []]));
    for (let round = 0; round < rounds; round += 1) {
      const order = paths.map(([path]) => path).sort(() => Math.random() - 0.5);
      for (const path of order) seen.get(path).push(await ask(path, header));
    }
    const all = [...seen.values()];
    const value_of = (name) => (answer) => answer.headers.find(([n]) => n === name)?.[1];
    // A header that holds a number which is made for each answer, as
    // the time a framework says an answer took, is no text to compare.
    // Among many answers the same number comes again and again, and of
    // two handfuls of them each has its own share of every one, so
    // that the more often a site was asked, the surer a route seemed
    // told. Such a header is compared as time is, below: by whether
    // its numbers at a route lie above or below those at the names
    // beside it. How long an answer is, is no such number.
    const numbers = new Set();
    for (const [name] of all[0][0].headers) {
      const made_for_each = (answers) => {
        const values = answers.map(value_of(name));
        return values.every(is_a_number) && new Set(values).size > 1;
      };
      if (!dropped.has(name) && name !== "content-length" && all.every(made_for_each)) numbers.add(name);
    }
    if (numbers.size > 0) say("note", `compared as numbers, since each is made for its answer: ${[...numbers].join(", ")}`);
    // A header whose value is another with nearly every answer, and no
    // number, says nothing of the path that so few answers could show:
    // it is left out, and said to be. Such is a name that is made for
    // each answer. Of fewer than four answers to a path, only every one
    // being another says so.
    const always_new = new Set();
    for (const [name] of all[0][0].headers) {
      const nearly_each_time = (answers) => {
        const values = new Set(answers.map(value_of(name))).size;
        return values === answers.length || (answers.length >= 4 && values > answers.length / 2);
      };
      if (!dropped.has(name) && !numbers.has(name) && all.every(nearly_each_time)) always_new.add(name);
    }
    if (always_new.size > 0) say("note", `left out of what is compared, since nearly every answer has another: ${[...always_new].join(", ")}`);
    // What an answer is compared by: its status, its body and each of
    // its headers, the length it states without the path said back.
    const parts = (answer) => {
      const of_it = new Map([["status", String(answer.status)], ["body", answer.body]]);
      for (const [name, value] of answer.headers) {
        if (dropped.has(name) || always_new.has(name) || numbers.has(name)) continue;
        of_it.set(name, name === "content-length" ? String(Number(value) - (said_back.get(answer.path) ?? 0)) : value);
      }
      return of_it;
    };
    // What differs between two names that the part has neither of is
    // the path's own doing, and no part of the comparison.
    const own_doing = (got) => {
      const found = new Set();
      for (const pair of siblings) {
        if (pair.length < 2) continue;
        const [one, other] = pair.map((path) => got.get(path).map(parts));
        for (const name of new Set([...one, ...other].flatMap((answer) => [...answer.keys()]))) {
          const values = (answers) => answers.map((answer) => answer.get(name) ?? "");
          if (name !== "status" && shares_apart(values(one), values(other)) >= OF_THE_PATH) found.add(name);
        }
      }
      return found;
    };
    const of_the_path = own_doing(seen);
    if (of_the_path.size > 0) {
      say("note", `left out of what is compared, since it differs from one name the part does not have to another: ${[...of_the_path].join(", ")}`);
    }
    const written_without = (left_out) => (answer) =>
      [...parts(answer)]
        .filter(([name]) => !left_out.has(name))
        .map(([name, value]) => `${name}: ${value}`)
        .join("; ");
    const written = written_without(of_the_path);
    // The parts that two groups of answers differ in, the status aside.
    const differ_in = (one, other) => {
      const [a, b] = [one.map(parts), other.map(parts)];
      return [...new Set([...a, ...b].flatMap((answer) => [...answer.keys()]))].filter((name) => {
        const values = (answers) => answers.map((answer) => answer.get(name) ?? "");
        return name !== "status" && !of_the_path.has(name) && shares_apart(values(a), values(b)) > SHARES_APART;
      });
    };
    const named = (parts_that_differ) => (parts_that_differ.length > 0 ? `another ${parts_that_differ.join(", ")}` : "each in another share");
    const statuses = (answers) => [...new Set(answers.map((answer) => answer.status))].join(" and ");
    // How two groups of answers are said to differ: by their statuses,
    // or where those are alike by the parts that are not.
    const told_by = (there, beside_it) =>
      `${statuses(there)} there, ${statuses(beside_it)} at the names beside it that are not` +
      (statuses(there) === statuses(beside_it) ? `, with ${named(differ_in(there, beside_it))}` : "");

    for (const path of has) {
      const let_in = seen.get(path).find((answer) => answer.status >= 200 && answer.status < 300);
      if (let_in) say("fail", `${who} is answered ${let_in.status} at ${path}: it is served to whoever asks, or a copy of the staff's answer is`);
      // Whatever its status, an answer that says what the route shows
      // has given it to whoever is kept out.
      if (seen.get(path).some((answer) => answer.shown)) {
        say("fail", `to ${who} an answer at ${path} says what the route was said to show: whoever is kept out is answered with it`);
      }
    }
    for (const answers of all) {
      const cached = answers.map(kept_by_a_cache).find(Boolean);
      if (cached) warn_once(`to ${who} an answer says that a cache between may keep it (cache-control: ${cached}): it would be given to whoever asks next`);
    }

    // Each route against the two names beside it. Taken together, one
    // route among many that tells would be lost among those that do not.
    let alike = true;
    for (const [at, route] of has.entries()) {
      const [there, beside_it] = [seen.get(route), siblings[at].flatMap((path) => seen.get(path))];
      if (shares_apart(there.map(written), beside_it.map(written)) > SHARES_APART) {
        alike = false;
        say("fail", `to ${who} the answers tell that ${route} is there: ${told_by(there, beside_it)}`);
      }
      for (const name of numbers) {
        const of_it = (answers) => answers.map((one) => Number(value_of(name)(one)));
        const lie = apart(of_it(there), of_it(beside_it));
        if (Math.abs(lie) <= CERTAIN) continue;
        // Chance gives as much once in a thousand times, and a site is
        // asked of many numbers. The route and the names beside it are
        // asked anew, and the number tells where it lies as far to the
        // same side again.
        const anew = new Map([route, ...siblings[at]].map((path) => [path, []]));
        for (let round = 0; round < rounds; round += 1) {
          for (const path of [...anew.keys()].sort(() => Math.random() - 0.5)) anew.get(path).push(await ask(path, header));
        }
        const [there_anew, beside_it_anew] = [of_it(anew.get(route)), of_it(siblings[at].flatMap((path) => anew.get(path)))];
        const lie_anew = apart(there_anew, beside_it_anew);
        if (Math.abs(lie_anew) > CERTAIN && Math.sign(lie_anew) === Math.sign(lie)) {
          alike = false;
          say("fail", `to ${who} the number in ${name} tells that ${route} is there: ${median(there_anew)} there, ${median(beside_it_anew)} at the names beside it that are not`);
        }
      }
    }
    if (alike) say("pass", `to ${who} a route that is there and one that is not are answered alike (${has.length} of them, ${rounds} answers of each)`);

    if (timing !== "off") {
      let told = false;
      let widest = 0;
      let unseen = MILLISECONDS_APART;
      for (const [at, route] of has.entries()) {
        const [there, beside_it] = [seen.get(route), siblings[at].flatMap((path) => seen.get(path))].map((answers) => answers.map((one) => one.took));
        const [fast, slow] = [median(there), median(beside_it)];
        widest = Math.max(widest, Math.abs(fast - slow));
        // How far apart the two would have to lie to show in as many
        // answers as these, given how much they vary.
        const sorted = [...there, ...beside_it].sort((a, b) => a - b);
        const spread = (sorted[Math.floor(sorted.length * 0.75)] - sorted[Math.floor(sorted.length * 0.25)]) / 1.349;
        unseen = Math.max(unseen, CERTAIN * 1.2533 * spread * Math.sqrt(1 / there.length + 1 / beside_it.length));
        if (Math.abs(apart(there, beside_it)) > CERTAIN && Math.abs(fast - slow) > MILLISECONDS_APART) {
          told = true;
          say(
            timing === "warn" ? "warn" : "fail",
            `to ${who} the time of an answer tells that ${route} is there: ${fast.toFixed(2)} ms there, ${slow.toFixed(2)} ms at the names beside it that are not`,
          );
        }
      }
      if (!told) {
        say(
          "pass",
          `to ${who} the time of an answer does not tell a route that is there from one that is not: at most ${widest.toFixed(2)} ms between them; ` +
            `less than about ${unseen.toFixed(2)} ms would not have shown in this many answers`,
        );
      }
    }
    // The same with the other methods, a few times each: what is
    // answered, and not how long it takes.
    for (const method of also) {
      const got = new Map();
      for (let round = 0; round < Math.min(rounds, 4); round += 1) {
        for (const [path, is] of paths) {
          if (is !== "elsewhere") got.set(path, [...(got.get(path) ?? []), await ask(path, header, method)]);
        }
      }
      let same = true;
      for (const [at, route] of has.entries()) {
        const [there, beside_it] = [got.get(route), siblings[at].flatMap((path) => got.get(path))];
        if (shares_apart(there.map(written), beside_it.map(written)) > SHARES_APART) {
          same = false;
          say("fail", `to ${who} the answers to ${method} tell that ${route} is there: ${told_by(there, beside_it)}`);
        }
      }
      if (same) say("pass", `to ${who} the answers to ${method} are alike as well`);
    }
    // The same with each path's last slash the other way, a few times
    // each. A server or a framework may send a path on to the one with
    // a slash, or without, where that is a route, and so say that it is
    // one. Where each is sent is the path's own doing, as between two
    // names that are not there, and is left out the same way.
    {
      const turned = (path) => (path.endsWith("/") ? path.slice(0, -1) : `${path}/`);
      const got = new Map();
      for (let round = 0; round < Math.min(rounds, 4); round += 1) {
        for (const [path, is] of paths) {
          if (is !== "elsewhere") got.set(path, [...(got.get(path) ?? []), await ask(turned(path), header)]);
        }
      }
      const as_turned = written_without(own_doing(got));
      let same = true;
      for (const [at, route] of has.entries()) {
        const [there, beside_it] = [got.get(route), siblings[at].flatMap((path) => got.get(path))];
        if (shares_apart(there.map(as_turned), beside_it.map(as_turned)) > SHARES_APART) {
          same = false;
          say("fail", `to ${who} the answers tell that ${route} is there, asked for as ${turned(route)}: ${told_by(there, beside_it)}`);
        }
      }
      if (same) say("pass", `to ${who} the answers are alike with the last slash the other way as well`);
    }
    // Whether the part itself shows is worth knowing, and is no failure:
    // what is kept is which routes it has.
    const [not_there, outside] = [absent.flatMap((path) => seen.get(path)), seen.get(elsewhere)];
    const [slow, outside_took] = [median(not_there.map((one) => one.took)), median(outside.map((one) => one.took))];
    const shown_by = differ_in(not_there, outside);
    if (shown_by.length > 0 || shares_apart(not_there.map(written), outside.map(written)) > SHARES_APART) {
      say(
        "warn",
        `${who} can tell that something is kept under ${under}: a name the part does not have is answered with ` +
          `${named(shown_by)} than ${elsewhere}, which the site does not have either`,
      );
    } else if (
      timing !== "off" &&
      Math.abs(apart(not_there.map((one) => one.took), outside.map((one) => one.took))) > CERTAIN &&
      Math.abs(slow - outside_took) > MILLISECONDS_APART
    ) {
      say("warn", `${who} can tell that something is kept under ${under}: an answer there takes ${slow.toFixed(2)} ms, and ${outside_took.toFixed(2)} ms for ${elsewhere}, which the site does not have either`);
    }
    // A cache between that kept what this caller was answered would
    // give it to the staff now.
    for (const path of staff_at) {
      const again = await ask(path, as_staff);
      if (again.status < 200 || again.status >= 300) {
        say("fail", `after ${who} asked, the staff are answered ${again.status} at ${path}: something between keeps an answer and gives it to whoever asks next`);
      } else if (again.shown === false) {
        say("fail", `after ${who} asked, the staff are answered at ${path} (${again.status}), and not with what it was said to show`);
      }
    }
  }

  // What the site sends to whoever asks may name what the answers keep:
  // its page, the scripts the page loads or tells a browser to fetch
  // ahead, their maps, what it tells crawlers, and what a framework
  // publishes of its interface.
  try {
    const origin = new URL(base).origin;
    const page = await fetch(base + "/", { redirect: "follow" });
    const text = await page.text();
    const linked = [...text.matchAll(/<script[^>]+src=["']([^"']+)["']/gi), ...text.matchAll(/<link[^>]+href=["']([^"']+\.m?js(?:\?[^"']*)?)["']/gi)]
      .map((found) => new URL(found[1], base + "/"))
      .filter((script) => script.origin === origin);
    const scripts = [...new Map(linked.map((script) => [script.href, script])).values()].slice(0, MOST_SCRIPTS);
    const sent = [["the page at /", text, "is sent to every browser"]];
    for (const script of scripts) {
      sent.push([script.pathname, await (await fetch(script)).text(), "is sent to every browser"]);
      const map = await fetch(`${script.origin}${script.pathname}.map`, { redirect: "manual" });
      sent.push([`${script.pathname}.map`, map.status === 200 ? await map.text() : (await map.arrayBuffer(), ""), "is given to whoever asks"]);
    }
    for (const published of PUBLISHED) {
      const file = await fetch(base + published, { redirect: "manual" });
      sent.push([published, file.status === 200 ? await file.text() : (await file.arrayBuffer(), ""), "is given to whoever asks"]);
    }
    for (const [where, content, how] of sent) {
      const names = [...has.filter((path) => content.includes(path)), ...(content.includes(start + "/") && !has.some((path) => content.includes(path)) ? [`${start}/`] : [])];
      if (names.length > 0) say("warn", `${where} ${how} and names ${names.join(", ")}`);
    }
  } catch {
    say("note", "the page at / and what it loads could not be read");
  }

  return { ok: lines.every((line) => line.level !== "fail"), lines };
}
