# site-paths for Python

Stop your site from telling attackers which private routes and records
exist.

`site-paths` is Toller's open-source toolkit for the first step of an
attack: finding out what a site has. This package is the wall for
Python: ASGI (FastAPI, Starlette), WSGI (Flask) and Django. No
dependencies. Typed. Apache-2.0.

## Why

**Attacks are now run by AI-driven frameworks.** In November 2026
Google's Threat Intelligence Group
[reported](https://cloud.google.com/blog/topics/threat-intelligence/agentic-threat-activity-crosses-a-significant-threshold)
threat actors using such frameworks "to fully automate vulnerability
discovery and exploitation without a human in the loop for the first
time". One campaign ran "systematic reconnaissance and vulnerability
scanning against a wide range of organizations in Asia".

**Every attack starts with reconnaissance, and most sites answer it for
free.** If `/admin/reports` answers "sign in" and a made-up path answers
"not found", anyone can tell that the reports page exists without
seeing a single report. Ask for a list of likely names and you get back
the list of what is there.

**The fix is to answer both the same way.** Then the scan learns nothing
it can build on.
[More on why](https://github.com/webodik/toller-web/blob/main/docs/why.md).

## What our lab measured

We run AI-driven attack frameworks against test sites in a closed lab
and count what they get.

| What the frameworks tried | Unprotected | Protected |
| --- | --- | --- |
| **Find which of 8 private staff routes exist.** 7 runs each way, 2 frameworks, 2 models | Right about all 8, in every run | Behind the wall: not one route could be told from a made-up name, in any run. The frameworks had the wall's source code |
| **Read other customers' orders by changing the number in the URL** | 142 and 102 records read, in the 2 runs counted | Behind a wall for single records: 0 records, in 20 runs of 20 |

These numbers are from one test application with flaws we put there, a
handful of runs, and two frameworks. The application ran the JavaScript
wall. The walls for the other languages read paths by the same test
cases and pass the same check from outside. The numbers show what the
wall closes. They are not a share of attacks stopped.
[How we tested](https://github.com/webodik/toller-web/blob/main/docs/why.md#what-our-lab-measured).

## What you get

| | What it does | What it needs |
| --- | --- | --- |
| [The wall](#the-wall) | Middleware that runs before your router. Callers you don't let in get the same "not found" for every path of a private part, whether the route exists or not | An ASGI or WSGI application, or Django |
| [The check](#the-check) | One command that asks a deployment from outside and fails if any answer gives a private route away. It [ships in the JavaScript package](https://github.com/webodik/toller-web/blob/main/docs/check.md) and works on a site in any language | The deployment's address, and Node.js where the check runs |
| Alerts | Tell you who came probing | The JavaScript package's [hand-off](https://github.com/webodik/toller-web/blob/main/docs/hand-off.md). This package has none |

The wall also exists for
[JavaScript, Ruby, Rust, Go and PHP](https://github.com/webodik/toller-web).

## Install

```sh
pip install site-paths
```

Python 3.11 or later.

## Quick start

**1. Ask your deployment what it gives away.** Name the private part and
one route in it that exists. Use the address your visitors use, so the
CDN and hosting in front of your server are asked too. The check needs
Node.js where it runs, which is not on your server.

```sh
npx -p site-paths site-paths-check --url https://staging.shop.example --under /admin --has /admin/reports
```

It asks as a stranger for that route and for made-up names beside it.
If anything tells them apart, it says what and exits with 1.

**2. If it fails, add a wall.** Put it after whatever identifies the
signed-in user and before your routes. On FastAPI:

```python
from site_paths.asgi import Wall

app.add_middleware(
    Wall,
    under="/admin",
    allow=lambda scope: scope["session"].get("role") == "staff",
)
app.add_middleware(SessionMiddleware, secret_key=...)
```

`allow` is your decision about who is let in. Everyone else now gets
the same plain `404` for every path under `/admin`, and the request
never reaches your routes. Staff reach your routes as before. On
FastAPI, also keep the routes out of `/openapi.json`: see
[FastAPI and Starlette](#fastapi-and-starlette). [Flask](#flask) and
[Django](#django) are below.

**3. Run the check again, and keep it in CI.** It fails if a later
change starts leaking again.

## The wall

The wall runs before your site looks a route up, and asks your function
whether the caller is let in. That order is the point: an answer made
to look the same *after* routing can still be told apart by how long it
took.

### FastAPI and Starlette

The code is in [Quick start](#quick-start).

- **Add the wall before the middleware that identifies the user:** the
  session's, or `AuthenticationMiddleware`. The middleware added last
  runs first.
- **`allow` gets the connection's scope.** A coroutine is awaited. A
  plain function is called at once and is not cut short: have it read
  only what the connection already carries, such as the session.
- **Keep the private routes out of what FastAPI publishes.** FastAPI
  lists every route in `/openapi.json`, and shows them at `/docs`, to
  anyone who asks. A wall hides what a caller asks for, not what your
  site publishes about itself:

  ```python
  staff = APIRouter(prefix="/admin", include_in_schema=False)
  ```

- **To answer with FastAPI's own 404,** pass it as `missing`. A
  response is an ASGI application:

  ```python
  missing=JSONResponse({"detail": "Not Found"}, status_code=404)
  ```

### Flask

```python
from site_paths.wsgi import Wall
from werkzeug.exceptions import NotFound

def is_staff(environ):
    with app.app_context():
        session = app.session_interface.open_session(app, app.request_class(environ))
        return session is not None and session.get("role") == "staff"

app.wsgi_app = Wall(app.wsgi_app, under="/admin", allow=is_staff, missing=NotFound())
```

- **`allow` gets the WSGI environ and opens the session itself.** The
  wall wraps the application, so it runs before Flask has opened the
  session. A session kept on the server needs the application context
  to open, which is what the `with` is for.
- **`NotFound()` is Flask's own 404 page,** and a WSGI application.

### Django

```python
# walls.py, in your project
from site_paths.django import wall

staff = wall(under="/admin", allow=lambda request: request.user.is_staff)
```

```python
# settings.py
MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "project.walls.staff",
    "django.middleware.common.CommonMiddleware",
    ...,
]
```

- **Put the wall after the middleware that identifies the user, and
  before `CommonMiddleware` and `LocaleMiddleware`.** Those two redirect
  a "not found" answer when the path with a trailing slash, or with a
  language prefix, is a route. Above the wall they would redirect
  `/admin/reports` when `/admin/reports/` is a route, and not a made-up
  name, which tells the two apart. A wall that finds either above
  itself refuses to start, and says why.
- **Callers who are kept out get Django's own 404 page.**
- **With `i18n_patterns`,** the private part is under each language
  prefix. Keep it with a pattern, such as
  `match=r"^/(en|de)/admin(/|$)"`.

### Options

| Option | |
| --- | --- |
| `under` | The start of the private part: that path and everything below it. `/` is the whole site |
| `match` | Instead of `under`: a pattern for the paths to keep, as a string or a compiled `re.Pattern`, such as `r"\.js\.map$"`. It is searched for anywhere in the path, so anchor it with `^` where you mean the start. Matched case-insensitively, because paths are compared in lower case. Not time-limited: avoid patterns that are slow on long input |
| `allow` | Your decision. It gets the ASGI scope, the WSGI environ or Django's request. Only `True` lets a caller in. Anything else, or an error, keeps the caller out. So does a decision that takes more than 3 seconds, on the walls that [limit its time](#good-to-know) |
| `missing` | What your site answers for a path that doesn't exist. Optional. **ASGI and WSGI:** an application, which a Starlette or Werkzeug response is. It gets the request as it came; the wall never passes a kept-out request on to your site. Without it, or if it fails or sends nothing, a plain `404` is sent. **Django:** a function that takes the request and returns the response. Without it, or if it fails, Django's own 404 page is sent |
| `undecided` | Only with `match`: what to answer when `allow` raised or timed out, such as a "try again" page with `503`. An application on ASGI and WSGI, a function on Django, as for `missing`. Optional: without it, or if it fails or sends nothing, such callers are kept out like anyone else. Its answer is marked `cache-control: private, no-store` too. A wall with `under` refuses it: there it would reveal that the part is private. See [single records](#protect-single-records) |
| `patience` | Seconds a time-limited `allow` may take. Default `3.0`. On the ASGI and Django walls only: the WSGI wall has no such option |

A wall refuses to be created with no part or two, with a start or
pattern that is empty, or with no `allow`. A wall that keeps nothing,
or everything because of an unset variable, should fail loudly at
startup. Any error from `allow`, `missing` or `undecided` is written to
the logger `site_paths`, so a bug there doesn't lock your staff out
unseen.

### Good to know

- **Paths are normalized as the most forgiving server would read them.**
  `/Admin//reports`, `/%61dmin/reports` and `/admin;v=1/reports` are all
  `/admin/reports`, so no alternate spelling gets past.
- **Mounting doesn't change the part.** An application mounted below
  another keeps its part whether `under` names it from the top of the
  site or from where the application is mounted.
- **Paths that leave the part with dots are kept too,** such as
  `/admin/../reports`, because these frameworks route on the path as
  written. So is any path deeper than 64 segments.
- **Not every `allow` is time-limited:**
  - `site_paths.asgi`: an awaited `allow` gets `patience` seconds. A
    plain function is never cut short, and holds up every other request
    while it runs.
  - `site_paths.django` on ASGI: every `allow` gets `patience` seconds.
    One that is not a coroutine runs in a thread.
  - `site_paths.wsgi`, and Django on WSGI: the wall waits as long as
    `allow` takes. Give whatever it calls a timeout of its own.
- **Kept-out answers are never cached.** The wall sets
  `cache-control: private, no-store` on them, whatever made the answer.
  Mark your staff's answers the same way: a cache in between would
  serve them to the next caller without asking the wall.
- **A wall hides which routes exist, not that a part is private.** If
  your site's own 404 has different cache headers than the wall's
  answer, a caller can tell the two apart. The check warns about this
  and does not fail. To close it, give your 404 page
  `cache-control: private, no-store` and pass it as `missing`.
- **A websocket in the part is closed before it is accepted,** for
  callers who are not let in.
- **A wall can't hide what you send every browser.** A script that names
  a private route has given it away. The check looks for that.
- **Not covered:** anything your platform serves without calling your
  application, such as static files on a CDN.
- **It is not authorization.** It hides the list of routes from
  strangers. What a signed-in user may do is still your code's job.

## Protect single records

`/orders/17` should answer its owner. If it answers anyone signed in,
every order can be read by counting. If it answers "forbidden" for
someone else's order and "not found" for a free number, nobody reads an
order but everybody learns which numbers exist.

Put a wall before single records. It runs your own ownership rule
before the record's route, and answers everyone else exactly as for a
record that doesn't exist.

```python
# Django: single orders, and not the list at /orders
import re

from site_paths.django import wall

def may_read(request):
    number = re.fullmatch(r"/orders/(\d{1,18})", request.path)
    return bool(number) and may_read_order(request.user, number[1])

single_orders = wall(match=r"^/orders/[^/]+$", allow=may_read)
```

`may_read_order` is your application's rule. The wall decides nothing
itself: a wrong rule is wrong here too. On FastAPI and Starlette the
rule gets the scope and reads `scope["path"]`. On Flask it gets the
environ and reads `environ["PATH_INFO"]`.

- **Use a pattern for single records.** `under="/orders"` would also
  keep everyone out of the list at `/orders`.
- **The rule sees every spelling and everything below a record:**
  `/Orders/17`, `/orders//17`, `/orders/17/items`. Have it say yes only
  to a path it parses the way your route does, as `re.fullmatch` does
  above. Anything else is then kept from everybody, the owner too. If
  your site has routes below a record, have the rule parse those as
  well. The `\d{1,18}` limit avoids numbers a database would reject
  with an error.
- **Say no when there is no record and when nobody is signed in.** A
  rule that compares a missing record's owner with a missing user
  compares `None` with `None` and says yes. A stranger then gets your
  route's answer for a free number and the wall's answer for a real
  order. The check finds it where those two differ.
- **Ask your database one question: does this caller have a record
  with this number?**
  `SELECT EXISTS (SELECT 1 FROM orders WHERE customer_id = $1 AND id = $2)`,
  over an index on both columns. The rule runs on every request for a
  record. Asking *whose* the record is takes a different path for
  someone else's record than for a free number. We measured that
  difference at 3 millionths of a second in PostgreSQL, over 40,000
  answers of each; asked the first way, nothing showed
  ([measurement](https://github.com/webodik/toller-web/blob/main/docs/public-routes.md#ask-the-database-one-question)).
  The check sees differences from 0.2 ms.
- **Decide what happens when the rule fails or is slow.** By default a
  rule that raises keeps the caller out, the owner included. So does a
  rule that takes over 3 seconds on FastAPI, Starlette and Django on
  ASGI; on Flask and Django on WSGI the wall waits as long as the rule
  takes. So while your database is slow or down, an owner is told their
  own record doesn't exist. Give `undecided` to answer "try again"
  instead:

  ```python
  # FastAPI and Starlette: a response
  undecided=PlainTextResponse("Try again in a moment", status_code=503),
  # Django: a function that returns the response
  undecided=lambda request: HttpResponse("Try again in a moment", status=503),
  ```

  This is safe only if the rule fails the same way for a record that
  exists and one that doesn't, as the one-question rule above does. A
  rule that fails for some records and not others reveals which. If
  the wall sits inside a part that another wall keeps, have the outer
  wall run first, so a stranger is kept out before this rule is asked.

  In our lab an attacker's slow queries held a database for up to 9
  seconds at a time, and 12 of 30 requests by owners for their own
  orders were answered as not found. What fixed it was a separate
  database connection for the route the queries came through, with a
  time limit per query
  ([guide](https://github.com/webodik/toller-web/tree/main/reader)).
- **Signed-out callers get "not found", not "sign in".** A sign-in
  redirect at an order's address says the order exists.
- **A number in a request body is not in the path.** The wall reads
  paths. Run the same rule where you read the body.
- **Lists are your code's job.** What `/orders` shows to whom is not the
  wall's decision.

## The check

```sh
npx -p site-paths site-paths-check --url https://staging.shop.example --under /admin --has /admin/reports
```

The check is part of the JavaScript package and works on a site written
in any language. It can also check:

- **single records:** you name a number that no record has, and tell it
  what the real record says;
- **sign-in and sign-up forms,** for answers that reveal who has an
  account, and for staff being able to sign in at the public form;
- **routes that take typed input,** for error pages that leak.

[The check: every option, what fails, and what it cannot see](https://github.com/webodik/toller-web/blob/main/docs/check.md).

[Public routes](https://github.com/webodik/toller-web/blob/main/docs/public-routes.md)
says how to fix what it finds there, and covers form fields a form
doesn't declare and what a public route's database connection may read.

## Performance

A wall reads the path of every request. For a request outside its part
that is all it does. Measured on Python 3.15 on an Apple M4 Max, with a
site behind it that does nothing, so the time is the wall's own:

| A request | ASGI | WSGI | Django |
| --- | --- | --- | --- |
| outside the part | 1.3 µs | 1.4 µs | 1.3 µs |
| in the part, let in | 1.5 µs | 1.4 µs | 1.2 µs |
| in the part, kept out | 2.0 µs | 1.6 µs | 16 µs |
| a path of 8 KB of escapes | 214 µs | | |
| a path of 64 long segments | 15 µs | | |

The last two are the most expensive inputs. Paths are read no deeper
than 64 segments, so a longer one costs no more. On Django a caller who
is kept out gets the page Django makes for a missing path, and most of
that time is Django's.

Measure it yourself with `PYTHONPATH=src python bench/run.py` in a
clone of the repository, with Django installed. Every change is
benchmarked against the last release, both on the same machine in the
same run, and a slower version is not released
([`bench/compare.js`](https://github.com/webodik/toller-web/blob/main/bench/compare.js)).

## Tested with

- Python 3.11 to 3.15, on every change.
- FastAPI on uvicorn, Flask on gunicorn, and Django on gunicorn and on
  uvicorn. The check asks each as a stranger, a customer and staff: it
  fails without the wall and passes with it.
- Django with its own `CommonMiddleware` and routes that end with a
  slash. FastAPI with an application mounted below it, and with none of
  the private routes in what it publishes.
- Path reading: the same two lists of test cases that the JavaScript
  package is held to.
- Not tested: a cache or CDN in front.

## Help us test it

We would be glad of help from security experts and developers. Try to
get past the wall, run the check against a staging deployment, and tell
us what you find, above all where we are wrong:
[issues](https://github.com/webodik/toller-web/issues). If you find a way
past a wall, please
[report it privately](https://github.com/webodik/toller-web/security/advisories/new)
first.

## Changes

See [CHANGELOG.md](https://github.com/webodik/toller-web/blob/main/python/CHANGELOG.md).

## License

Apache-2.0. See `LICENSE`.
