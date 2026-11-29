// How answers are held against one another, by whatever asks a
// deployment: what the answers say, how often each comes, and how long
// they take.

const LETTERS = "abcdefghijklmnopqrstuvwxyz";
// How far the shares of the answers to two groups of requests may lie
// apart before the answers tell the groups apart: half the summed
// difference of the shares, where nought is alike and one is nothing in
// common.
export const SHARES_APART = 0.25;
// A difference in time counts when it is one that chance gives less
// than once in a thousand runs and is more than this many milliseconds.
export const CERTAIN = 3.29;
export const MILLISECONDS_APART = 0.2;

export function made_up(length = 9) {
  let word = "";
  for (let at = 0; at < length; at += 1) word += LETTERS[Math.floor(Math.random() * LETTERS.length)];
  return word;
}

export async function digest(bytes) {
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

// Whether what a header says is a number and nothing else.
function is_a_number(value) {
  return value !== undefined && value.trim() !== "" && Number.isFinite(Number(value));
}

export function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

// How surely the values of one group lie above or below those of
// another: the rank-sum of the two, as a number of standard deviations
// from what chance gives.
export function apart(one, other) {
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

// Whether two groups of so many values can lie surely apart at all:
// with every value of one above every value of the other, the rank-sum
// is as far from what chance gives as it can be, and among few values
// that is not far enough to count.
export function can_lie_apart(one, other) {
  return (one * other) / 2 / Math.sqrt((one * other * (one + other + 1)) / 12) > CERTAIN;
}

// Half the summed difference between the shares that each answer has
// among two groups of answers.
export function shares_apart(one, other) {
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

export const value_of = (name) => (answer) => answer.headers.find(([n]) => n === name)?.[1];

// The headers of an answer as they are compared, without those that
// are no part of the comparison. A cookie that an answer sets is two
// things: that it is set, by its name and with what is said of it, and
// what it holds. A cookie whose every answer holds another word says
// nothing by the word, and tells all the same by its name where one
// request is given it and another is not. When it runs out is a time,
// which is another with every answer.
export function headers_of(answer, dropped) {
  const headers = [];
  for (const [name, value] of answer.headers) {
    if (dropped.has(name)) continue;
    if (name !== "set-cookie") {
      headers.push([name, value]);
      continue;
    }
    const [pair, ...said] = value.split(";");
    const cut = pair.indexOf("=");
    const cookie = (cut === -1 ? pair : pair.slice(0, cut)).trim();
    const of_it = said.map((one) => one.trim()).map((one) => (/^expires=/i.test(one) ? "expires" : one));
    headers.push([`set-cookie ${cookie}`, of_it.join("; ")], [`set-cookie ${cookie} (what it holds)`, cut === -1 ? "" : pair.slice(cut + 1).trim()]);
  }
  return headers;
}

// The headers that are no text to compare, among groups of answers
// that each hold the answers to one request. `dropped` are the names
// that are no part of the comparison at all.
//
// A header that holds a number which is made for each answer, as the
// time a framework says an answer took, comes again and again among
// many answers, and of two handfuls of them each has its own share of
// every one, so that the more often a site was asked, the surer a
// difference seemed. Such a header is compared as time is: by whether
// its numbers in one group lie above or below those in another. How
// long an answer is, is no such number.
//
// A header whose value is another with nearly every answer, and no
// number, says nothing of a request that so few answers could show: it
// is left out. Such is a name that is made for each answer. Of fewer
// than four answers to a request, only every one being another says so.
export function made_for_each_answer(groups, dropped) {
  const numbers = new Set();
  const always_new = new Set();
  for (const [name] of groups[0][0].headers) {
    if (dropped.has(name)) continue;
    const a_number_each = (answers) => {
      const values = answers.map(value_of(name));
      return values.every(is_a_number) && new Set(values).size > 1;
    };
    const nearly_each_time = (answers) => {
      const values = new Set(answers.map(value_of(name))).size;
      return values === answers.length || (answers.length >= 4 && values > answers.length / 2);
    };
    if (name !== "content-length" && groups.every(a_number_each)) numbers.add(name);
    else if (groups.every(nearly_each_time)) always_new.add(name);
  }
  return { numbers, always_new };
}
