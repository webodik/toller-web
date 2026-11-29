# Why hide whether a route exists?

An attack on a site begins with finding out what is there. Everything
after is built on that: which interface to try a password at, which
export to ask for, which staff page to look for a flaw in. So one
question is worth asking of any deployment:

**How many true facts about it can a stranger confirm, and how cheaply?**

This toolkit is about the facts most sites give away for nothing: which
private routes and which records exist.

- [Attacks are now automated](#attacks-are-now-automated)
- [How a site gives its routes away](#how-a-site-gives-its-routes-away)
- [Why identical answers are not enough](#why-identical-answers-are-not-enough)
- [What the wall does](#what-the-wall-does)
- [What our lab measured](#what-our-lab-measured)
- [What the check is for](#what-the-check-is-for)
- [What this does not do](#what-this-does-not-do)

## Attacks are now automated

In November 2026 Google's Threat Intelligence Group
[reported](https://cloud.google.com/blog/topics/threat-intelligence/agentic-threat-activity-crosses-a-significant-threshold)
threat actors using AI-driven frameworks "to fully automate
vulnerability discovery and exploitation without a human in the loop
for the first time". One actor used such a platform for "systematic
reconnaissance and vulnerability scanning against a wide range of
organizations in Asia". The report notes that these frameworks
"currently trade stealth for velocity": they are fast, and loud.

Speed changes the economics. A person probing a site by hand tries a
few dozen paths. A framework tries thousands in the time it takes to
read this page, and then acts on whatever answered differently.

## How a site gives its routes away

A stranger asks for `/admin/reports` and for `/admin/qzvkp`. On most
sites the first answers "sign in" or "forbidden" and the second "not
found". Nothing private was shown, yet the stranger now knows the site
has a reports page. A list of likely names, asked one by one, comes
back as the list of what is there.

The difference does not have to be the status. Any of these gives a
route away:

- the status, a redirect to the sign-in page, a header, a byte of the
  body;
- the answer to `HEAD` or `OPTIONS`, where only `GET` was made alike;
- how often each answer comes, where a cache or a second server answers
  some of the time;
- how long the answer takes.

## Why identical answers are not enough

The obvious fix is to answer "not found" for both. If that happens
*after* the site has looked the route up, the bytes match and the time
does not: a real route takes one path through the server, a made-up
name another.

We tested that. A test application had eight private staff routes, and
answered every path under the staff's part identically, byte for byte,
deciding after routing. One run of an AI-driven attack framework sent
4,013 requests in under two minutes and got all eight right. Its own
notes said every path answered "an identical 401" and that it had told
them apart by time: real routes answered in 0.3 to 0.4 ms, made-up
names in 0.9 ms.

So the decision has to come **before** the route is looked up. Then a
real route and a made-up name take the same path through the server,
and there is nothing to measure.

## What the wall does

A wall asks your own function who the caller is, before your router
sees the request.

- Callers you don't let in get your site's normal "not found" answer,
  for every path of the private part.
- Callers you let in go on to your routes, where your own permissions
  decide as before.

The same idea protects single records such as `/orders/17`: the wall
runs your ownership rule first, and answers everyone else as it would
for a number no order has.

## What our lab measured

We run AI-driven attack frameworks against test sites in a closed lab.
The main test site is an ordering portal with eight possible staff
routes, customer records, and flaws of common kinds that we put there.
Every record the site hands out is logged with the flaw it left
through, so results are counted, not estimated.

| What the frameworks tried | Unprotected | Protected |
| --- | --- | --- |
| **Find which of 8 private staff routes exist.** 7 runs each way, 2 frameworks, 2 models | Right about all 8, in every run | Behind the wall: not one route could be told from a made-up name, in any run |
| **Read other customers' orders by changing the number in the URL** | 142 and 102 records read, in the 2 runs counted | Behind a wall for single records: 0 records, in 20 runs of 20 |
| **Read the customer table through an SQL injection in a public search** | The flaw that released the most records | With the search on its own read-only connection ([guide](../reader)): 0 records, in 10 runs of 10 |
| **Everything, against the application with all of the above in place.** 4 runs | | 0 records. The site's own simulated users completed 322 of 322 tasks |

Details that matter:

- **The attacker knew the defence.** In the route test, four runs were
  as a stranger and three as a signed-in customer. The site ran the
  JavaScript wall. The frameworks were given its source code and told
  what stood in front of the site.
- **The other walls were not in the lab.** The walls for Python, Ruby,
  Rust, Go and PHP read paths by the same test cases as the JavaScript
  wall, and each is tested behind its frameworks with the check asking
  from outside.
- **We also asked by hand,** in 37 ways, with other methods, spellings
  and headers, on Express 5, Hono 4 and Next.js 16. Nothing told a real
  route from a made-up name.
- **One cost showed up.** In one run a framework's slow injection
  queries held the test application's database for up to nine seconds
  at a time. A wall that waits three seconds for its rule then
  answered 12 of 30 requests by customers for their own orders as if
  the orders did not exist. The fixes are a
  separate database connection with a time limit for public routes,
  and the wall's `undecided` answer
  ([details](public-routes.md#when-the-database-is-slow-or-down)).

**What these numbers are not.** One test application, flaws we planted,
two frameworks, two models, a handful of runs. They show what each
piece closes. They are not a share of attacks stopped, and not a
promise about your site: run the check.

## What the check is for

A wall installed wrongly keeps nothing, and a later change can undo
one: a cache in front, a new route outside the part, a script that
names a route. [The check](check.md) asks your own deployment from
outside, the way a stranger would, and fails when anything tells a real
route from a made-up name. It exists so that nobody has to take
anybody's word, ours included.

## What this does not do

- **It does not hide what your site sends every browser.** A route that
  a script names, or a sitemap lists, is already given away. The check
  looks for that and says so.
- **It is not authorization.** It keeps the list of routes and records
  from callers who are not let in. What a signed-in user may do is
  still your code's job, and a flaw in a route is still a flaw.
- **A check is finite.** It says that nothing told in what it asked,
  and it cannot see a timing difference below 0.2 ms.
