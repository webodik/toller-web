// Hands a site's chosen paths over to be answered elsewhere.
//
// A site has a few paths that nothing of the site asks for. A request
// for one of them is passed to the address the site's owner was given,
// and what comes back is the answer. Every other request is the site's:
// `handle` returns nothing for it, and takes no time over it.
//
// Which paths those are is asked for at that address, with the site's
// key, when the first request comes and again every minute, away from
// any request. So a path that is added or taken away is one here within
// that minute, and nothing is put into the site again. When the address
// does not answer, the last list it gave is kept; when it has given none
// yet, every request is the site's.
//
// What leaves the site with a request that is passed on: its method,
// its path and query, the visitor's address and browser name, what the
// visitor says of the copy of a file it holds, and the site's key. No
// cookie, no authorization and no body, with one exception: under the
// site's own address for a model, the key a request presents and its
// body go along, since nothing of the site asks for anything there.
//
// A path may be one where nothing is answered elsewhere: the site
// itself answers it, as any path it does not have. A request for such a
// path is passed on without being waited for. Waiting would make the
// site's answer there later than its answer for any other path it does
// not have, and the delay would say which paths those are. Nothing a
// request carries changes that: whoever read this file can ask for no
// delay.
//
// A wall keeps part of a site from whoever the site does not let in
// (`wall`, below). It is decided here, by the site's own function, and
// depends on nothing elsewhere.

import { KEPT_BY_NO_CACHE, without_slashes_at_the_end, written } from "./shared.js";

const LIST_PATH = "/_edge/v1/paths";
// An owner's check of the hand-off asks a path with a word in this
// parameter. Nothing here knows such a request from any other: it is
// passed on as any is, and the check asks afterwards, at the address,
// what was told there.
const CHECK_PARAMETER = "check";
// How many requests may be on their way at once without being waited for.
const MOST_GOING = 32;

const KEY_HEADER = "x-site-key";
const ADDRESS_HEADER = "x-client-address";
// What a visitor says of the copy of a file it holds, or of the part of
// one it wants: a file there is answered to that as any file is.
const OF_A_COPY = ["if-none-match", "if-modified-since", "range", "if-range"];

const UTF8 = new TextEncoder();
// Reads bytes as letters. Bytes that are no letter read as the mark for
// one.
const LETTERS = new TextDecoder();

// A path as the most forgiving server would read it: escapes decoded, a
// backslash or a doubled slash as one slash, what follows a semicolon
// in a part left out, dots resolved, in lower case. Some servers take
// what follows a semicolon for parameters of the part and find the
// route without them.
export function plain(path) {
  return read(path).plain;
}

// The most segments a path is read to. No site has a page deeper, and
// reading on would cost time that whoever writes a long address decides.
const DEEPEST = 64;

// The number a letter of an escape stands for, or none.
function hex(byte) {
  if (byte >= 0x30 && byte <= 0x39) return byte - 0x30;
  const small = byte | 0x20;
  return small >= 0x61 && small <= 0x66 ? small - 0x57 : -1;
}

// A path with its escapes read: an escape is the byte it names, and a
// letter that is written out is the bytes it is escaped as, so that a
// letter beyond ASCII reads the same either way.
function unescaped(path) {
  // Most paths have no escape and no letter beyond ASCII, and are what
  // they read as.
  if (!/[%\u0080-\uffff]/.test(path)) return path;
  const bytes = UTF8.encode(path);
  let read_to = 0;
  for (let at = 0; at < bytes.length; read_to++) {
    const high = bytes[at] === 0x25 ? hex(bytes[at + 1]) : -1;
    const low = high < 0 ? -1 : hex(bytes[at + 2]);
    if (low < 0) {
      bytes[read_to] = bytes[at];
      at += 1;
    } else {
      bytes[read_to] = (high << 4) | low;
      at += 3;
    }
  }
  return LETTERS.decode(bytes.subarray(0, read_to));
}

// Reads a path: its plain form, and every place it stands at on the way
// there, each the plain form of a start of it. A server that does not
// resolve dots finds a route by the path as it is written, so
// `/admin/../users` stands in `/admin` to that server though its plain
// form is `/users`. A wall compares its part with all of them. `deep`
// says that the path has more segments than are read.
function read(path, whole = true) {
  let merged = unescaped(path).replaceAll("\\", "/");
  if (/[A-Z]/.test(merged)) merged = merged.replace(/[A-Z]+/g, (letters) => letters.toLowerCase());
  const ends_in_slash = merged.endsWith("/");
  let slash = ends_in_slash;
  // Where the path stands so far.
  let place = "";
  const stood = [];
  let segments = 0;
  for (let at = 0; at < merged.length; ) {
    let end = merged.indexOf("/", at);
    if (end < 0) end = merged.length;
    const segment = merged.slice(at, end);
    at = end + 1;
    const parameters = segment.indexOf(";");
    const piece = parameters < 0 ? segment : segment.slice(0, parameters);
    if (piece === "") continue;
    segments += 1;
    // A wall asks only where a path stands and whether it is deeper
    // than paths are read: its segments are read no further than says
    // that.
    if (!whole && segments > DEEPEST) break;
    if (piece === "." || piece === "..") {
      if (piece === "..") place = place.slice(0, Math.max(place.lastIndexOf("/"), 0));
      slash = true;
    } else {
      place += "/" + piece;
      if (segments <= DEEPEST) stood.push(place);
      slash = ends_in_slash;
    }
  }
  const plain_form = place === "" ? "/" : slash ? place + "/" : place;
  if (stood.at(-1) !== plain_form) stood.push(plain_form);
  return { plain: plain_form, stood, deep: segments > DEEPEST };
}

// How a request's path is read where a wall stands: as the address of
// the request has it, and as the server was asked for it where that is
// said (`told.path`). An address of the platform's own kind has its
// dots resolved before anybody sees it, and the server's router may be
// looking at the path as it was written. Mostly the two are one path,
// and it is read once.
function readings(url, told) {
  const read_of = [read(url.pathname, false)];
  if (typeof told.path === "string" && told.path !== url.pathname) read_of.push(read(told.path, false));
  return read_of;
}

// The visitor's address as the header says that whatever stands before
// the site's server writes: the last of a list. A proxy adds the address
// it saw at the end, and everything before that is what the client
// itself sent and is not believed.
function named(request, header) {
  const said = request.headers.get(header)?.split(",").at(-1).trim();
  return said || null;
}

// The list as it is compared with requests. Of each path it keeps what
// kind it is: the site's address for a model, one where something is
// answered, or one where nothing is. Unless the list says that nothing
// is answered, the answer is waited for.
function sorted(paths) {
  const list = { whole: new Map(), under: [] };
  for (const entry of paths) {
    if (typeof entry?.path !== "string" || !entry.path.startsWith("/")) continue;
    const found = { start: entry.path, kind: entry.model ? "model" : entry.answers !== false ? "answered" : "quiet" };
    if (entry.model || entry.match === "prefix") list.under.push(found);
    else list.whole.set(entry.path, found);
  }
  // The longest start first: `listed` takes the first that fits.
  list.under.sort((one, other) => other.start.length - one.start.length);
  return list;
}

// Which of the list's paths a request is at: the one that is the whole
// of its path, else the longest that is a start of it, or none. That is
// the address's own rule, so both read a request alike. Under the
// site's address for a model a request leaves with the key it presents
// and its body, so it matters that no shorter start decides.
function listed(list, path) {
  return list.whole.get(path) ?? list.under.find((entry) => path.startsWith(entry.start)) ?? null;
}

// A bare answer that nothing is there. No cache between may keep it: it
// would be given to whoever asks next, the staff among them.
const NOTHING_THERE = () =>
  new Response("Not Found\n", {
    status: 404,
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": KEPT_BY_NO_CACHE },
  });
// A decision that did not come in time.
const LATE = Symbol("late");
// What a wall's decision is where it could not be had: it failed, or
// did not come in time.
const UNDECIDED = Symbol("undecided");

// One wall, as requests are compared with it.
//
//   under     the start of the part that is kept: the path itself and
//             everything below it, however a request spells it
//   match     or a pattern for the paths that are kept, tried on the
//             path in its plain form, from its start each time and in
//             either case
//   allow     the site's own decision: given the request, it answers
//             true for a caller who is let in. Anything else, an error
//             and an answer that does not come in `patience`
//             milliseconds all mean that the caller is not
//   missing   what the site answers for a path it does not have: given
//             the request, it returns that answer. Left out, a bare 404
//             is answered, which may differ from the site's own and so
//             show that something is kept here, though not what. Where
//             it fails or returns no answer, the bare 404 is answered.
//             Whatever answers, the answer says that no cache may keep
//             it
//   undecided for a wall with a pattern: what the site answers where
//             the decision could not be had, since `allow` failed or
//             did not come in `patience`. Given the request, it
//             returns that answer, as a page that says to try again.
//             Left out, such a caller is kept out as one whom `allow`
//             did not let in: an owner of a record is then answered
//             that the record is not there. It tells nothing of what
//             is there only where `allow` fails alike for what is
//             there and what is not. Under a part it would say that
//             the part is kept, and is not taken. Where it fails or
//             returns no answer, the caller is kept out. Whatever
//             answers, the answer says that no cache may keep it
//   failed    told of what went wrong in `allow`, `missing` or
//             `undecided`, for the owner's log. Left out, it is written
//             where the platform writes what goes wrong
//   told      for a hand-off: the path of the site's list at which the
//             owner is told of a caller this wall keeps out, where the
//             list has it. That path is then the wall's alone: what is
//             asked under it and no wall keeps is the site's, and
//             nothing of it is passed on. It is for a wall whose
//             pattern keeps less than a start of the list covers, as
//             single records and not their list. Left out, the owner is
//             told at whichever path of the list the request is under,
//             and what else is asked under that path is passed on as at
//             any path of the list
function walled({ under, match, allow, missing = NOTHING_THERE, undecided, patience = 3_000, failed = written, told }) {
  if (typeof allow !== "function") throw new TypeError("a wall needs the site's own decision of who is let in");
  if ((under === undefined) === (match === undefined)) {
    throw new TypeError("a wall keeps what is under a path, or what fits a pattern");
  }
  if (match !== undefined && !(match instanceof RegExp)) throw new TypeError("a wall's pattern is a regular expression");
  // A setting that was read from nowhere names nothing, and would keep
  // the whole of a site.
  if (under !== undefined && (typeof under !== "string" || under.trim() === "")) {
    throw new TypeError("the start of a wall's part names nothing: the whole of a site is `/`");
  }
  if (match !== undefined && ["", "(?:)"].includes(match.source.trim())) {
    throw new TypeError("the pattern of a wall names nothing: the whole of a site is under `/`");
  }
  if (told !== undefined && (typeof told !== "string" || !told.trim().startsWith("/"))) {
    throw new TypeError("where the owner is told of a wall is a path of the site's list");
  }
  if (undecided !== undefined && typeof undecided !== "function") {
    throw new TypeError("what answers where a wall's decision could not be had is something to call");
  }
  if (undecided !== undefined && match === undefined) {
    throw new TypeError("an answer for a decision that could not be had is for a wall with a pattern: under a part it would say that the part is kept");
  }
  // Whatever goes wrong in telling of it changes nothing.
  const tell = (error) => {
    try {
      failed(error);
    } catch {}
  };
  const base = under === undefined ? null : plain(under).replace(/\/$/, "");
  // A pattern marked to go on from where it last stopped would fit only
  // some of the times it is tried: it is tried without those marks. And
  // it is tried in either case: a path is read in small letters, so a
  // pattern with a capital would fit nothing as it is written, and its
  // wall would keep nothing.
  const pattern = match && new RegExp(match.source, `${match.flags.replace(/[gyi]/g, "")}i`);
  const in_part = (path) => (base === null ? pattern.test(path) : path === base || path.startsWith(base + "/"));
  return {
    // The path of the site's list that is this wall's alone, where it
    // has one.
    told: told === undefined ? null : plain(told.trim()),
    // Whether a request is in the part: its path stands there at some
    // point, in some reading of it, or is deeper than a path is read.
    covers: (read_of) => read_of.some((one) => one.deep || one.stood.some(in_part)),
    // Whether the caller is let in: true, false, or that it could not
    // be had, where the owner has an answer for that. Without one, a
    // decision that could not be had is a no.
    async allows(request, told) {
      let waiting;
      try {
        // The time a decision may take begins as it is asked for, and
        // not as it gives what is awaited: what it did before that is
        // of its time.
        const asked_at = Date.now();
        const decision = allow(request, told);
        // A decision that is made at once is not waited for.
        if (typeof decision?.then !== "function") return decision === true;
        const late = new Promise((done) => {
          waiting = setTimeout(done, Math.max(patience - (Date.now() - asked_at), 0), LATE);
        });
        const answer = await Promise.race([decision, late]);
        if (answer === LATE) {
          tell(new Error(`a wall's decision did not come in ${patience} milliseconds`));
          return undecided === undefined ? false : UNDECIDED;
        }
        return answer === true;
      } catch (error) {
        tell(error);
        return undecided === undefined ? false : UNDECIDED;
      } finally {
        clearTimeout(waiting);
      }
    },
    // The answer for a caller of whom `allow` said true, false, or
    // nothing that could be had: nothing where the request is the
    // site's to answer.
    async answer(let_in, request, told) {
      if (let_in === true) return null;
      if (let_in !== UNDECIDED) return this.refuse(request, told);
      try {
        const answer = await undecided(request, told);
        // A word of the server's own kind, for what answers there.
        if (typeof answer === "symbol") return answer;
        if (!(answer instanceof Response)) throw new TypeError("what answers where a decision could not be had returned no `Response`");
        // Whoever made the answer, no cache between may keep it.
        const headers = new Headers(answer.headers);
        headers.set("cache-control", KEPT_BY_NO_CACHE);
        return new Response(answer.body, { status: answer.status, statusText: answer.statusText, headers });
      } catch (error) {
        // With no answer of the owner's for it, the caller is kept out.
        tell(error);
        return this.refuse(request, told);
      }
    },
    // The answer for a caller who is kept out. Whatever goes wrong in
    // making it, the caller is still kept out, and with the wall's own
    // answer.
    async refuse(request, told) {
      // The bare answer says of caches what every answer here says.
      if (missing === NOTHING_THERE) return NOTHING_THERE();
      try {
        const answer = await missing(request, told);
        // A word of the server's own kind, for what answers there.
        if (typeof answer === "symbol") return answer;
        if (!(answer instanceof Response)) throw new TypeError("what answers a caller who is kept out returned no `Response`");
        // Whoever made the answer, no cache between may keep it.
        const headers = new Headers(answer.headers);
        headers.set("cache-control", KEPT_BY_NO_CACHE);
        return new Response(answer.body, { status: answer.status, statusText: answer.statusText, headers });
      } catch (error) {
        tell(error);
        return NOTHING_THERE();
      }
    },
  };
}

// Keeps part of a site from whoever the site does not let in.
//
// Before the site looks a route up, its own `allow` says whether the
// caller is let in. Whoever is not gets, for every path of the part,
// what the site answers for a path it does not have: a route that is
// there and one that is not are answered alike, so that nothing says
// which the site has. Whoever is let in goes on to the site, where its
// own permissions still decide.
//
// Returns `keep(request, told)`: the answer for a caller who is kept
// out, or nothing when the request is the site's to answer.
export function wall(settings) {
  const kept = walled(settings);
  return async function keep(request, told = {}) {
    if (!kept.covers(readings(new URL(request.url), told))) return null;
    return kept.answer(await kept.allows(request, told), request, told);
  };
}

// Makes the hand-off of one site.
//
//   host      the address the site's owner was given
//   key       the site's key for handing over
//   visitor   the name of the header in which whatever stands before the
//             server names the visitor's address, such as
//             `x-forwarded-for`. Name only a header that it writes itself
//             whatever a client sent: any other is the client's to forge.
//             Left out, the caller says who the visitor is
//   fetch     how to ask it (the platform's own, when left out)
//   every     milliseconds after which the list is asked for again
//   patience  milliseconds a request waits for an answer there, and the
//             first request for the first list
//   rest      milliseconds after an answer failed or did not come in
//             which nothing is passed on: every request is the site's,
//             at once. Without it each request for one of the paths
//             would wait out its patience while the address is down,
//             and the waits would say which paths those are
//   failed    told of what went wrong, for the owner's log; nothing a
//             visitor is sent says so
//   walls     parts of the site that are kept from whoever the site
//             does not let in, each as `wall` takes it. Where two cover
//             a path, a caller is let in only by both. A caller who is
//             kept out is answered here, and the owner is told when the
//             list has the path: of the part, and of nothing that was
//             asked there, since a path or a query of the site's own
//             may hold what is private. A caller who is let in is the
//             site's, and nothing of the request leaves
//
// Returns `handle(request, told)`: the answer to a request for one of
// the paths, or nothing when the request is the site's to answer. A
// request that names no visitor is passed nowhere.
// `told.path` is the path as the server was asked for it, where the
// request's own address is not that: a wall reads both.
// `told.address` names the visitor's address where no header does, and
// `told.body` gives the request's body where the request itself holds
// none: it is called only for a request whose body goes along.
// `told.waitUntil`, where the platform has one, is given what was sent
// without being waited for, so that it is not cut off when the answer
// has gone out.
export function handoff({ host, key, visitor, fetch = globalThis.fetch, every = 60_000, patience = 3_000, rest = 10_000, failed = () => {}, walls = [] }) {
  if (!host || !key) throw new TypeError("the hand-off needs the address it was given and the site's key");
  const base = without_slashes_at_the_end(host);
  const kept = walls.map(walled);
  let list = null;
  let asked = -Infinity;
  let asking = null;
  let waited = false;
  let resting = -Infinity;

  async function ask() {
    const answer = await fetch(base + LIST_PATH, {
      headers: { [KEY_HEADER]: key },
      redirect: "manual",
      signal: AbortSignal.timeout(patience),
    });
    if (answer.status !== 200) {
      await answer.body?.cancel();
      throw new Error(`the list of paths was answered ${answer.status}`);
    }
    const told = await answer.json();
    if (!Array.isArray(told?.paths)) throw new Error("what was answered is no list of paths");
    list = sorted(told.paths);
  }

  // Asks for the list unless it is being asked for. It never throws:
  // the list that was there stays.
  function refresh() {
    asked = Date.now();
    asking ??= ask()
      .catch((error) => failed(error))
      .finally(() => {
        asking = null;
      });
    return asking;
  }

  // Passes a request on and gives back what was answered there, or
  // nothing when it is the site's to answer: what is not there, what
  // failed there and what did not come.
  async function pass(request, url, address, model, told) {
    const there = base + url.pathname + url.search;
    const headers = {
      [KEY_HEADER]: key,
      [ADDRESS_HEADER]: address,
      "user-agent": request.headers.get("user-agent") ?? "",
    };
    // What is asked at the site's address for a model leaves with the
    // key it presents; anything else with what the visitor says of the
    // copy it holds.
    for (const name of model ? ["authorization", "content-type"] : OF_A_COPY) {
      const value = request.headers.get(name);
      if (value !== null) headers[name] = value;
    }
    // What cannot be asked there with what a visitor sent, as with a
    // method or a header that no request can have, is not passed on. It
    // says nothing of the address, and so does not put the hand-off to
    // rest: whoever sent it would keep the visitors after it from being
    // answered there, and the owner from being told of them.
    try {
      new Request(there, { method: request.method, headers });
    } catch (error) {
      failed(error);
      return null;
    }
    try {
      if (model) {
        // It leaves with its method and its body as well, and is
        // answered with whatever comes back.
        const body = ["GET", "HEAD"].includes(request.method) ? undefined : (told.body?.() ?? request.body);
        return await fetch(there, {
          method: request.method,
          headers,
          body,
          ...(body ? { duplex: "half" } : {}),
          redirect: "manual",
          signal: AbortSignal.timeout(Math.max(patience, 60_000)),
        });
      }
      const answer = await fetch(there, {
        method: request.method,
        headers,
        redirect: "manual",
        // A slow answer holds no visitor for long.
        signal: AbortSignal.timeout(patience),
      });
      // What is not there, and what failed there, is the site's to
      // answer, as any path it does not have. Everything else is the
      // answer.
      if (answer.status !== 404 && answer.status < 500) return answer;
      await answer.body?.cancel();
      if (answer.status >= 500) resting = Date.now() + rest;
    } catch (error) {
      // An answer that fails or does not come is no answer.
      resting = Date.now() + rest;
      failed(error);
    }
    return null;
  }

  // Passes a request on without waiting for what is answered there, and
  // lets go of the answer. No more than a few are on their way at once:
  // whoever sends requests by the thousand costs the site no more than
  // that, and the owner's log is told how many were not sent.
  let going = 0;
  let not_sent = 0;
  function tell(request, url, address, told) {
    if (going >= MOST_GOING) {
      not_sent += 1;
      return;
    }
    going += 1;
    const sent = pass(request, url, address, false, told)
      .then((answer) => answer?.body?.cancel())
      .finally(() => {
        going -= 1;
        if (going === 0 && not_sent > 0) {
          failed(new Error(`${not_sent} requests were not passed on: ${MOST_GOING} were on their way already`));
          not_sent = 0;
        }
      });
    told.waitUntil?.(sent);
  }

  // Tells the owner of a caller a wall kept out: that somebody asked in
  // the part, at the part's own path in the list, with no word of what
  // was asked there. A path or a query of the site's own may hold what
  // is private, as an address or a word to reset a password by. The
  // word of an owner's check alone goes along, so that the owner's own
  // check of the part is known for one where it is told.
  function tell_of_the_part(request, found, address, told) {
    const part = new URL(found.start, request.url);
    const word = new URL(request.url).searchParams.get(CHECK_PARAMETER);
    if (word !== null) part.searchParams.set(CHECK_PARAMETER, word);
    tell(new Request(part, { headers: { "user-agent": request.headers.get("user-agent") ?? "" } }), part, address, told);
  }

  async function handle(request, told = {}) {
    const url = new URL(request.url);
    const path = plain(url.pathname);
    // A wall is decided before anything else, and by the site alone: it
    // stands whether or not the list has come and the address answers.
    // Where more than one covers the path, the caller is let in only by
    // every one of them, whatever order they were given in.
    const read_of = kept.length > 0 ? readings(url, told) : [];
    let wall = null;
    let unsure = null;
    for (const one of kept) {
      if (!one.covers(read_of)) continue;
      const let_in = await one.allows(request, told);
      if (let_in === true) continue;
      // A decision that could not be had is remembered, and the walls
      // that are left are still asked: a caller whom another wall keeps
      // out is kept out, and is told nothing of a decision here.
      if (let_in === UNDECIDED) {
        unsure ??= one;
        continue;
      }
      wall = one;
      break;
    }
    // With no wall that keeps the caller out, a decision that could
    // not be had is answered by its owner's own answer for that, and
    // the owner is told of nobody: a caller whose store failed is no
    // stranger.
    if (wall === null && unsure !== null) return unsure.answer(UNDECIDED, request, told);
    const walled_in = wall === null && kept.some((one) => one.covers(read_of));
    if (walled_in) return null;
    if (list === null && !waited && !wall) {
      // The first request waits a moment for the first list, and no
      // other request ever waits for one.
      waited = true;
      await Promise.race([refresh(), new Promise((done) => setTimeout(done, Math.min(patience, 500)))]);
    } else if (Date.now() - asked >= every) {
      refresh();
    }
    const found = list === null || Date.now() < resting ? null : listed(list, path);
    const address = told.address ?? (visitor ? named(request, visitor) : null);
    if (wall) {
      // The caller is kept out, and is answered here. The owner is told
      // of it where the list has the path, or the path the wall says it
      // is told at: at once, or when the first list has come, which the
      // caller does not wait for. Whatever goes wrong in telling, the
      // caller is answered as one who is kept out: an answer of another
      // kind would say that the part is one the owner is told of.
      const told_at = () => (list === null || Date.now() < resting ? null : listed(list, wall.told ?? path));
      try {
        const at = told_at();
        if (address && at !== null) tell_of_the_part(request, at, address, told);
        else if (address && list === null) {
          const once_listed = refresh()
            .then(() => {
              const then = told_at();
              if (then !== null) tell_of_the_part(request, then, address, told);
            })
            .catch((error) => failed(error));
          told.waitUntil?.(once_listed);
        }
      } catch (error) {
        failed(error);
      }
      return wall.refuse(request, told);
    }
    if (found === null || !address) return null;
    // A path of the list that a wall is told at is that wall's alone.
    // What is asked under it and no wall keeps is the site's, as a
    // list beside single records is, and nothing of it leaves: a path
    // or a query of the site's own may hold what is private.
    if (kept.some((one) => one.told !== null && listed(list, one.told) === found)) return null;
    if (found.kind === "quiet") {
      // Nothing is answered there but by the site: it is not waited for.
      tell(request, url, address, told);
      return null;
    }
    return pass(request, url, address, found.kind === "model", told);
  }

  return handle;
}
