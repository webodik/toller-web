# Why hide whether a route exists?

An attack on a site begins with finding out what is there. Everything
after that is built on what was found: which interface to try a
password at, which export to ask for, which staff page to look for a
flaw in. So one question is worth asking of any deployment:

**How many true facts about it can a visitor confirm, and for how much
work?**

This package is about one kind of fact, which most sites give away for
nothing: which routes a private part of the site has.

## How a site gives its routes away

A stranger asks for `/admin/reports` and for `/admin/qzvkp`. On most
sites the first answers "sign in" or "forbidden" and the second "not
found". Nothing private was shown, and yet the stranger now knows that
the site has a reports page. A list of likely names, asked one by one,
comes back as the list of what is there.

The difference does not have to be the status. Any of these tells:

- the status, a redirect to the sign-in page, a header, a byte of the
  body;
- the answer to `HEAD` or `OPTIONS` where the answer to `GET` was made
  alike;
- how often each answer comes, where a cache or a second server
  answers some of the time;
- how long the answer takes.

## Why answering alike is not enough

The obvious mending is to answer "not found" for both. Where that is
done after the site has looked the route up, the bytes are alike and
the time is not: a route that is there takes one way through the
server, and a name that is not takes another.

We tried that in a lab, against a test application with eight staff
interfaces. In one deployment every path of the staff's part answered
alike in every byte, decided after the route was found. One run of an
automated attack tool driven by a language model asked 4,013 times in
under two minutes and had all eight right. It wrote that every path
answers "an identical 401" and that it had told them apart by time:
routes that were there answered in 0.3 to 0.4 ms, made-up names in
0.9 ms.

So the decision has to come before the route is looked up. Then a
route that is there and a name that is not go the same way through the
server, and there is nothing to measure.

## What the wall does

A wall asks your own function who the caller is, before your router
sees the request. Whoever is not let in gets what your site answers for
a path it does not have, for every path of the part. Whoever is let in
goes on to your routes, where your own permissions decide as before.

In the same lab, with nothing in front, two such tools named every
staff interface that was there, in each of seven runs on two models.
Behind this package's wall, seven
runs by two such tools on two models, four as a stranger and three as a
signed-in customer, could not tell for any of the eight whether it
exists, though they had been given this package's code and told what
stood in front of the site. Asking by hand in 37 ways, with other
methods, spellings and headers, found nothing that tells a route that
is there from a name that is not, on Express 5, Hono 4 or Next.js 16.

## What the check is for

A wall that is put in wrongly keeps nothing, and a later change can
undo one: a cache in front, a new route outside the part, a script that
names a route. The check asks your own deployment, from outside, the
way a stranger would, and fails when anything tells a route that is
there from a name that is not. It is there so that nobody has to take
anybody's word, ours included.

## What this does not do

- **It does not hide what your site sends every browser.** A route that
  a script names, or a sitemap lists, is already given away. The check
  looks for that and says so.
- **It is not authorization.** It keeps the list of routes from
  whoever is not let in. What a signed-in caller may do is still your
  own code's to decide, and a flaw in a route is still a flaw.
- **A check is finite.** It says that nothing told in what it asked,
  and it does not see a difference in time below a fifth of a
  millisecond. It does not say what scanning the whole of a site would
  cost.
- **The numbers above are a lab's.** One test application, two tools,
  two models, a handful of runs. They are why this package exists, and
  not a promise about your site: run the check.
