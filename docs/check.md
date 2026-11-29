# The check

`site-paths-check` asks a deployment from outside, the way a stranger
would, and fails if any answer gives away what should stay private. It
needs only the deployment's address, so it runs wherever your tests
run, against a site written in any language.

It is part of the JavaScript package
[`site-paths`](https://github.com/webodik/toller-web/tree/main/js).

- [Run it](#run-it)
- [Check a private part](#check-a-private-part)
- [Check single records](#check-single-records)
- [Check a form](#check-a-form)
- [Check typed input](#check-typed-input)
- [Exit codes](#exit-codes)
- [What it cannot see](#what-it-cannot-see)
- [Use it in your own tests](#use-it-in-your-own-tests)

## Run it

In a JavaScript project, install the package and run the version your
lockfile pins:

```sh
npm install --save-dev site-paths
node_modules/.bin/site-paths-check --help
```

Anywhere else, run it with `npx` and name the version, so that what you
hand a session to is a version you chose:

```sh
npx -p site-paths@0.1.11 site-paths-check --help
```

Keep the `-p site-paths`. Without it npm looks for a package named
`site-paths-check`, which is a placeholder of ours that checks nothing
and exits with 2.

**Three things to know before you point it at a site:**

- **Use the public address.** Then the CDN and hosting in front of your
  server are checked too.
- **Use a preview or staging deployment.** The form and input checks
  send real requests: wrong passwords count against the account you
  name, a sign-up creates an account, a contact form gets a dozen
  messages.
- **Sessions come from the environment**, never the command line:
  `WALL_STAFF` and `WALL_CUSTOMER`, each one header line such as
  `cookie: session=…`. They are never printed. Make them for the check
  alone and let them expire soon. The output names the routes you asked
  about, so don't run it where logs are public.

## Check a private part

```sh
WALL_STAFF="cookie: session=…" WALL_CUSTOMER="cookie: session=…" \
  site-paths-check --url https://staging.shop.example \
    --under /admin --has /admin/reports --has /admin/export.csv --customer-can /account
```

For each route you name with `--has`, it also asks for two made-up
names of the same shape beside it. Each path is asked twenty times, in
random order, without following redirects: as a stranger, and as a
customer and as staff if you gave their sessions.

| Option | |
| --- | --- |
| `--url` | The deployment |
| `--under` | The start of the private part |
| `--has` | A route in it that exists. Repeat for more |
| `--customer-can` | A route a signed-in customer can open, to prove the customer session works |
| `--rounds` | How often each path is asked. Default 20. Below 6 (or 8 with a single `--has-not` name) no timing difference can show, and the check says timing was not compared |
| `--timing fail\|warn\|off` | What a timing difference counts as. Use `warn` on an uneven network |
| `--ignore` | A header to leave out of the comparison. Repeat for more. Headers that change with nearly every answer, such as a request ID, are left out automatically and listed |
| `WALL_STAFF`, `WALL_CUSTOMER` | Environment: what each caller sends, as one header line |

**It fails (exit 1) when anything tells a real route from a made-up
name:**

- the status, a header or the body, or how often each answer comes, for
  `GET` and, a few times, `HEAD` and `OPTIONS`;
- the same with the trailing slash flipped: a framework that redirects
  `/admin/reports` to `/admin/reports/` only where that route exists
  has said it exists;
- a cookie that is set for one and not the other, whatever its value;
- response time, when the difference is more than 0.2 ms and more than
  chance explains;
- a number the site reports per answer, such as `X-Runtime`, when it is
  consistently higher or lower for the real route;
- staff being kept out, or a route being served to anyone who asks;
- a caller you named being redirected to sign in: the session expired
  and nothing was checked as that caller;
- staff no longer being answered after someone else asked, which means
  a cache in between kept the other caller's answer.

**It warns, without failing, when:**

- a caller can tell that *something* is private there, even though not
  which routes exist;
- an answer says a shared cache may keep it;
- something your site gives everyone names a private route: the page at
  `/`, a script it loads, a script's source map, `/robots.txt`,
  `/sitemap.xml`, or a published API description (`/openapi.json`,
  `/swagger.json`, `/v3/api-docs`).

## Check single records

A made-up name beside `/orders/17` is not a number and may never reach
the order's handler. So tell the check two things it cannot invent: a
number of the same shape that no record has, and something the real
record says.

```sh
WALL_STAFF="cookie: session=…" WALL_CUSTOMER="cookie: session=…" \
  site-paths-check --url https://staging.shop.example \
    --under /orders --has /orders/17 --shows A-1042 \
    --has-not /orders/990001 --has-not /orders/990002 \
    --customer-can /account
```

Give the record's **owner** as `WALL_STAFF` and **another customer** as
`WALL_CUSTOMER`. Then run it again the other way round, with the other
customer's own record.

| Option | |
| --- | --- |
| `--has-not` | A path that does not exist, to compare against instead of made-up names. Give two: what differs between them is then known to be noise |
| `--shows` | After a `--has`: text only the real answer contains, such as the order's reference. The check fails if the owner is answered without it, or anyone else with it. Needs `WALL_STAFF`. Never printed |

## Check a form

A sign-in that answers "wrong password" for a known address and "no
such account" for an unknown one tells anyone which addresses are your
customers. So does one that uses the same words but takes longer for a
known address.

```sh
site-paths-check --url https://staging.shop.example \
  --alike /login --form /login \
  --send 'email=anna@shop.example&password=not-hers' \
  --send 'email=nobody@shop.example&password=not-hers' \
  --shows 'Wrong email or password'
```

It sends each body twenty times, in random order, and fails if anything
tells them apart: status, a header, the body, a cookie set for one and
not the other, how often each answer comes, a number the site reports,
or response time. The first answer to each body is also compared on its
own, because a site may answer differently the first time.

| Option | |
| --- | --- |
| `--alike` | The path the form posts to |
| `--send` | One body to send: form-encoded (`a=1&b=2`) or JSON. Give two or more. Never printed |
| `--send-from` | The same, read from an environment variable, so a real password is not on the command line |
| `--shows` | Text the form's answer always contains, or part of the address it redirects to. Required: a site that rejects everything also answers everything alike, and would otherwise pass |
| `--form` | The page the form is on. Each body is then sent the way a browser submits that form: with the page's cookies, its hidden fields and the right origin. Needed for Django, Rails and Laravel, which reject a form without their CSRF token |
| `--rounds`, `--timing`, `--ignore` | As above. Below 8 rounds timing cannot show |

`{made-up}` in a body is replaced by nine random letters on every
request. Use it for a sign-up, where an address is only unused once:

```sh
  --alike /register --form /register \
  --send 'email=anna@shop.example&password=one-of-mine' \
  --send 'email={made-up}@shop.example&password=one-of-mine' \
  --shows 'Check your inbox'
```

**To check that staff cannot sign in at the public form,** send a staff
account's real password next to an unknown address. It fails if they
are answered differently:

```sh
AS_STAFF='email=ops@shop.example&password=…' \
  site-paths-check --url https://staging.shop.example \
    --alike /login --form /login \
    --send-from AS_STAFF \
    --send 'email=nobody@shop.example&password=not-theirs' \
    --shows 'Wrong email or password'
```

What is left out of the comparison, so that honest pages don't fail:

- whatever the page echoes back of what you sent, such as the address
  in a re-shown form;
- the CSRF token the form's own page set, and script nonces.

Any other hidden field is compared, because an application may put
account details there.

## Check typed input

A search that answers a single quote with "500 Internal Server Error"
has said that the input reached something that broke. That one answer
is how injections are found, by people and tools alike.

```sh
site-paths-check --url https://staging.shop.example \
  --typed '/search?q=pump&page=1' --typed '/products/{17}'
```

It sends input no visitor types to each place a route takes input, one
place at a time, as a stranger.

| Option | |
| --- | --- |
| `--typed` | A path as a visitor would request it. Every query field is input, and so is any part of the path in braces |
| `--send` | After `--typed`: a body to post, form-encoded or JSON. Every field is input. `{made-up}` works as above |
| `--form` | After `--typed`: the page the form is on, as above |
| `--shows` | After `--typed`: text the route's normal answer contains, or part of the address it redirects to. Required if the route normally answers with a refusal or a redirect |

**What it sends** to each place: a quote, a double quote, a backslash,
a null byte, invalid UTF-8, a broken percent escape, 5,000 letters, a
four-byte character; the field left out, given twice, given as a list
and as a map; and for a number: letters, a huge number, a negative one
and a fraction.

**It fails when:**

- an answer's status is 500 or above;
- an answer of any status contains a fault's own words: a stack trace,
  a PHP warning with file and line, a panic, a database error message,
  or a framework's debug page. It reports the kind, never the text;
- nothing sent to a field reached the route, because a rate limit
  (429), a dropped connection or a redirect answered instead;
- the route no longer answers normally at the end. A session that
  expired, or a rate limit that kicked in, leaves the rest unchecked.

## Exit codes

| Code | Meaning |
| --- | --- |
| 0 | Nothing that was asked gives anything away |
| 1 | Something does, or a caller you named was not let in. See the lines marked `FAIL` |
| 2 | It was not told what to check, or the deployment could not be checked |

A pass means nothing told *in what was asked*. A warning still matters,
and so does a caller you did not have it ask as.

## What it cannot see

- A timing difference below 0.2 ms, which someone who asks thousands of
  times may still measure.
- A fault that is answered with a status below 500 in your own words.
- What a route stores of what it was sent, such as an extra `role`
  field.
- What an answer leads to later. A sign-up that answers every address
  alike but creates the account at once still tells: signing in
  afterwards works only if the address was free.
- Anything behind a sign-in, for the input check.
- Anything it did not fetch.

## Use it in your own tests

```js
import { check, alike, typed } from "site-paths/check";

const found = await check({ url, under: "/admin", has: ["/admin/reports"], staff: "cookie: session=…" });
if (!found.ok) throw new Error(found.lines.filter((line) => line.level === "fail").map((line) => line.text).join("\n"));
```

Each returns `{ ok, lines }`, where every line has a `level` of
`pass`, `fail`, `warn` or `note`. The settings mirror the command's
options (`hasNot`, `customerCan`, `send`, `form`, …) and are typed in
[`check.d.ts`](https://github.com/webodik/toller-web/blob/main/js/src/check.d.ts).
