# site-paths

Stop your site from telling strangers which private routes exist.

If `/admin/reports` answers "sign in" and a made-up address answers
"not found", anybody can tell that your site has a reports page without
seeing a single report. Asking for a list of names gives the list of
what you have. Scanners do that in the first minutes of an attack, and
what they try next is built on it.
[Why hide whether a route exists?](https://github.com/webodik/toller-web/blob/main/docs/why.md)

This is the wall for Python: in your server, it answers every path of a
private part alike, there or not, for whoever your own code does not
let in. It is for ASGI (Starlette, FastAPI), WSGI (Flask) and Django.

No dependencies. Typed. Apache-2.0.

## Install

```sh
pip install site-paths
```

Python 3.11 or later.

## Quick start

**1. Ask your deployment what it gives away.** The check is one command
for a site written in anything, and needs Node.js where it runs, which
is not on your server. Name the private part and one route in it that
exists, at the address your visitors use:

```sh
npx -p site-paths site-paths-check --url https://staging.shop.example --under /admin --has /admin/reports
```

It asks as a stranger for that route and for made-up names beside it.
If anything tells them apart, it says what and ends with 1.
[What the check asks and what it takes](https://github.com/webodik/toller-web/tree/main/js#the-check).

**2. If it fails, put a wall before the part,** after whatever says who
is signed in and before your routes. On FastAPI:

```python
from site_paths.asgi import Wall

app.add_middleware(
    Wall,
    under="/admin",
    allow=lambda scope: scope["session"].get("role") == "staff",
)
app.add_middleware(SessionMiddleware, secret_key=...)
```

`allow` is your own decision about who is let in. Whoever is not gets
the same plain `404` for every path under `/admin`, so a route that is
there and one that is not look the same, and the request never reaches
your routes. Staff go on to your routes as before.

FastAPI also lists every route in `/openapi.json` to whoever asks. Leave
the part's routes out of it, with
`APIRouter(prefix="/admin", include_in_schema=False)`: a wall keeps what
is asked for, and not what the site publishes of itself.

**3. Run the check again, and keep it where your tests run.** It fails
when a later change lets an answer tell again.

## The wall

A wall runs before your site looks a route up, and asks your function
whether the caller is let in. That order is the point: an answer that
is made to look the same after the route was found can still be told
apart by how long it took.

### FastAPI and Starlette

See [Quick start](#quick-start).

- **Add the wall before the middleware that says who is signed in:**
  the session's, or `AuthenticationMiddleware`. The middleware that is
  added last runs first.
- **Leave the part's routes out of what FastAPI publishes.** FastAPI
  lists every route in `/openapi.json`, and shows them at `/docs`, to
  whoever asks. A wall keeps what is asked for, and not what the site
  says of itself:

  ```python
  staff = APIRouter(prefix="/admin", include_in_schema=False)
  ```

- **`allow` is given the connection's scope.** A coroutine is awaited,
  and a caller whose answer does not come in three seconds is kept out.
  A plain function is called at once and is not cut short: have it read
  only what the connection carries already, such as the session.
- **An application mounted below another** keeps its part whether
  `under` names it from the top of the site or from where the
  application is mounted.
- **To answer with FastAPI's own page for a missing path,** give it as
  `missing`. A response is an ASGI application:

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

The wall stands before the application, and so before Flask has opened
the session: `allow` is given the request's environment, and opens the
session itself as above. A session that is kept on the server needs the
application's context to open, which is what the `with` is for.

`NotFound()`, from `werkzeug.exceptions`, is the page Flask itself
answers with for a path it does not have, and a WSGI application. Left
out, the wall answers a plain `404`.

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

- **After the middleware that says who is signed in, and before
  `CommonMiddleware` and `LocaleMiddleware`.** Those two look at an
  answer that nothing is there and redirect where the path with a
  slash, or with a language before it, is a route. Above the wall they
  would redirect `/admin/reports` when `/admin/reports/` is a route,
  and not a name that is no route, which tells the two apart. A wall
  that finds either above itself does not start, and says why.
- **Whoever is not let in gets the site's own page for a missing
  path,** as Django makes it.
- **Where routes carry a language before them** (`i18n_patterns`), the
  part is under each language: keep it with a pattern, such as
  `match=r"^/(en|de)/admin(/|$)"`.
- **Where Django runs on ASGI,** a decision that is not a coroutine is
  made in a thread.

### Options

| Option | |
| --- | --- |
| `under` | The start of the part, as a visitor asks for it: the path itself and everything below it. `/` is the whole site |
| `match` | In place of `under`: a pattern for the paths to keep, such as `r"\.js\.map$"`. It is tried in either case, as a path is read. It is not cut short: a pattern that can take long on a long path is yours to avoid |
| `allow` | Your decision. Only `True` lets a caller in: anything else, or an error, keeps the caller out. So does a decision that is awaited and does not come in three seconds. What went wrong is written to the logger `site_paths`, so that a mistake there does not keep your staff out unseen |
| `missing` | What answers a caller who is kept out, in place of the plain `404`: your site's page for a path it does not have. For ASGI and WSGI an application, which a response of Starlette's or Werkzeug's is. It is given the request as it came, and is not your site: nothing that is kept out is passed on to it. Where it fails or sends nothing, the plain `404` is answered, and what went wrong is written as for `allow`. For Django: a function that returns the answer; left out, Django's own page for a missing path |
| `undecided` | For a wall with `match`: what answers where your decision could not be had, since `allow` failed or was late, as a page that says to try again (`503`). For ASGI and WSGI an application, as `missing` is; for Django a function that is given the request and returns a response. Left out, such a caller is kept out as any other. Under a part it is refused: there it would say that the part is kept. Where it fails or answers nothing, the caller is kept out. Whatever answers, no cache may keep it |

A wall cannot be made with no part or two, with a start or a pattern
that names nothing, or with no `allow`: a wall that keeps nothing, or
everything by a setting that was not made, is not one to find out
about later.

### What to know

- **A path is read as the most forgiving server would read it,** so no
  other spelling of it goes round: `/Admin//reports`, `/%61dmin/reports`
  and `/admin;v=1/reports` are all `/admin/reports`.
- **A path that enters the part and leaves it again by dots is kept
  too,** such as `/admin/../reports`: these frameworks find a route by
  the path as it is written. So is a path of more than 64 segments,
  wherever it leads.
- **No cache may keep what a caller who is kept out is answered.** The
  wall says `cache-control: private, no-store` on it, whatever made the
  answer. What your staff are answered is yours to mark the same: a
  cache in between that keeps it gives it to whoever asks next, and
  never asks the wall.
- **A wall hides which routes its part has, and not that a part is
  kept.** Your site's own `404` may say otherwise of caches than the
  wall's answer does, which tells the two apart; the check notes that
  with a warning and does not fail for it. If it matters to you, have
  your site's page for a missing path say `cache-control: private,
  no-store` as well, and give that page as `missing`.
- **A decision that is not awaited is not cut short:** on WSGI, and a
  plain function on ASGI. Give what it asks a time of its own to
  answer in.
- **A websocket in the part is closed before it is accepted,** for
  whoever is not let in.
- **A wall does not hide what your site sends every browser.** A script
  that names a route has given it away. The check looks for that.
- **It does not stand before** anything your platform serves without
  asking your application, such as static files at a CDN.
- **It is no replacement for authorization.** It keeps the list of
  routes from strangers. What a signed-in caller may do is still your
  code's to decide.

### A record that belongs to somebody

A wall can stand before single records as it stands before a part: an
order, an invoice, a file. It runs your application's own rule for who
may read the record, before the record's route. A caller the rule
turns away gets what your site answers for a record it does not have,
so an order that is another's and a number no order has look the same.

```python
# Django: single orders, and not the list at /orders
import re

from site_paths.django import wall

def may_read(request):
    number = re.fullmatch(r"/orders/(\d{1,18})", request.path)
    return bool(number) and may_read_order(request.user, number[1])

single_orders = wall(match=r"^/orders/[^/]+$", allow=may_read)
```

`may_read_order` is the rule your application has for an order, asked
here in one place before every route of one. The wall decides nothing
of its own: a rule that is wrong is wrong here too. On FastAPI and
Starlette the rule is given the connection's scope and reads the path
from `scope["path"]`; on Flask it is given the request's environment
and reads `environ["PATH_INFO"]`.

- **The pattern is for single records.** `under="/orders"` with this
  rule would keep everybody from the list at `/orders` as well.
- **The rule is asked of every spelling, and of what lies below a
  record.** `/Orders/17`, `/orders//17` and `/orders/17/items` all
  come to it. Have it say yes only to a path it reads as your route
  will, as `re.fullmatch` does above: whatever else comes to it is
  then kept from everybody, the order's owner too. A site with routes below a record, such as
  `/orders/17/items`, has the rule read those as well.
  The pattern takes a number of at most eighteen digits:
  a longer one is one that a store refuses with an
  error, at every request.
- **Have the rule say no where there is no record, and where nobody
  is signed in.** A rule that compares the owner of an order that is
  not there with a caller who is not signed in compares nothing with
  nothing, and says yes. The check finds it where the two answers
  differ: a stranger is then answered by your route at a number no
  order has, and by the wall at an order.
- **It asks your store at every request for a record,** let in or not.
  Ask whether this caller has a record of that number, in one question
  over an index of both, and not whose the record is: then an order
  that is another's and a number no order has go the same way through
  the store. Asked whose it is, PostgreSQL answered another's order
  three millionths of a second later, which showed in forty thousand
  answers of each; asked the first way, nothing showed
  ([measured](https://github.com/webodik/toller-web/blob/main/docs/public-routes.md#a-record-that-belongs-to-somebody)).
  The check sees a fifth of a millisecond.
- **A rule that fails or is late is a no, unless you say otherwise.**
  A rule that raises keeps the caller out, the record's owner among
  them, and so does one that is awaited and has not answered in three
  seconds, with FastAPI and Starlette and with Django on ASGI. With
  Flask, and Django on WSGI, the rule is called and waited for however
  long it takes. So while your store is slow or down, an owner is
  answered as for a record that is not there. `undecided` is your
  answer for that in its place, a page that says to try again:

  ```python
  undecided=PlainTextResponse("Try again in a moment", status_code=503),
  ```

  It tells nothing of which records there are only where the rule
  fails alike for a record that is there and one that is not, as a
  rule does that asks the store one thing by the caller and the
  number. A rule that fails for some records and not for others says
  by that answer which they are. And where such a wall stands inside
  a part that another wall keeps, have the part's wall asked first, so
  that a stranger is kept out of the part before this rule is asked.
  In our lab an attacker's slow statements held a store for up to nine
  seconds at a time, and twelve of thirty asks by owners for their own
  orders were answered as not there. What stopped it there was the
  store: a connection of its own for the route the statements came
  through, and a limit of time for a statement
  ([what a route for everybody may read](https://github.com/webodik/toller-web/tree/main/reader)).
- **Whoever is signed out is answered as for a record that is not
  there,** and is not sent to sign in: an answer that says "sign in"
  at an order's address says that the order is there.
- **A number in a request's body is not in its path.** The wall reads
  paths. Run the same rule where the body is read.
- **A list is your code's.** What `/orders` shows to whom is not the
  wall's to decide.

The check holds a record against a number that no record has, which
you name, and is told what the record says:
[the check, for a record](https://github.com/webodik/toller-web/tree/main/js#the-check).

**What else a route for everybody gives away** is asked by the same
check, of a site in any language: a form that says who has an account,
the staff's password being taken where everybody signs in, and text
that is answered with a fault. What mends each, a field the form does
not declare, and what a public route's connection may read, are in
[What a route for everybody gives away](https://github.com/webodik/toller-web/blob/main/docs/public-routes.md).

## What it costs

A wall reads the path of every request, and for a request outside its
part that is all it does. Measured on Python 3.15 on an Apple M4 Max,
in millionths of a second, with a site behind that does nothing, so
that the time is the wall's own:

| A request | ASGI | WSGI | Django |
| --- | --- | --- | --- |
| outside the part | 1.3 µs | 1.4 µs | 1.3 µs |
| in the part, from a caller who is let in | 1.5 µs | 1.4 µs | 1.2 µs |
| in the part, from a caller who is kept out | 2.0 µs | 1.6 µs | 16 µs |
| with a path of 8 KB of escapes | 214 µs | | |
| with a path of 64 long segments | 15 µs | | |

The last two are the addresses that cost a wall the most. It reads no
path further than 64 segments, so a longer one costs no more. On Django whoever is kept out is answered
with the page Django makes for a missing path, and the time is mostly
Django's.

To measure it on your machine, in a copy of this repository and with
Django installed:

```sh
PYTHONPATH=src python bench/run.py
```

Every change is measured against the last release, both on the same
machine in the same run, and a version that is slower is not released
([`bench/compare.js`](https://github.com/webodik/toller-web/blob/main/bench/compare.js)).

## What it was tried on

Python 3.11 to 3.15, on every change. FastAPI on uvicorn, Flask on
gunicorn, and Django on gunicorn and on uvicorn, each asked by the
check as a stranger, a customer and the staff: without the wall the
check fails, with it the check passes. Django with its own
`CommonMiddleware` and routes that end with a slash; FastAPI with an
application mounted below it, and with nothing of the part in what it
publishes. No cache or CDN was put in front. It reads a path by the same two
lists that the JavaScript package beside it is held to.

## Changes

**0.2.4.** A wall with a pattern may be given an answer for a decision
that could not be had (`undecided`): where `allow` fails or is late,
it is given in place of the answer that nothing is there, so that the
owner of a record is not told that it is gone while the store is down.
It is kept by no cache. Left out, a wall does as it did. The README
says how a rule for a record asks its store, and where to read what
else a route for everybody gives away.

**0.2.3.** A wall's pattern is tried in either case. A path is read in
small letters, so a pattern with a capital letter in it fitted nothing,
and its wall kept nothing: if a pattern of yours has one, update. A
wall that names its part with `under` was never so. The README says
how a wall stands before single records, such as an order by its
number, with your application's own rule for who may read one.

**0.2.2.** A wall takes less of a request: 1.3 µs where it took 2.5 µs
for a path outside its part, and 0.2 ms where it took 0.5 ms for an
address of 8 KB of escapes, in no more memory than before. Nothing
that a wall keeps or answers has changed.

**0.2.1.** A wall whose start or pattern names nothing is refused when
it is made: `under=""` kept the whole site. What goes wrong in `allow`
or `missing` is written to the logger `site_paths`.

**0.2.0.** `missing` is an application, and no longer a path. In 0.1.0
a path given as `missing` had the site itself asked for that path. A
wall that stood behind a router's lookup, as the middleware of a single
Starlette route does, then had the route answer whoever was kept out.
Where this README puts a wall that did not happen, but a wall now
passes nothing that is kept out on to the site, wherever it stands. A
path given as `missing` is refused when the wall is made: give the
response your site answers a missing path with in its place. An
application given as `missing` that fails or sends nothing is answered
for with the plain `404`.

## License

Apache-2.0: see `LICENSE`.
