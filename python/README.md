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
pip install "site-paths @ git+https://github.com/webodik/toller-web#subdirectory=python"
```

Python 3.11 or later. It is not at PyPI yet, so it is installed from
this repository.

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
    missing="/nothing-here",
)
app.add_middleware(SessionMiddleware, secret_key=...)
```

`allow` is your own decision about who is let in. `missing` is a path
your site does not have: whoever is not let in gets your site's own
answer for it, for every path under `/admin`, so a route that is there
and one that is not look the same. Staff go on to your routes as before.

**3. Run the check again, and keep it where your tests run.** It fails
when a later change lets an answer tell again.

## The wall

A wall runs before your site looks a route up, and asks your function
whether the caller is let in. That order is the point: an answer that
is made to look the same after the route was found can still be told
apart by how long it took.

### FastAPI and Starlette

See [Quick start](#quick-start). The middleware that is added last runs
first, so add the wall before the middleware that says who is signed
in: the session's, or `AuthenticationMiddleware`. `allow` is given the
connection's scope, and may be a coroutine.

### Flask

```python
from site_paths.wsgi import Wall

def is_staff(environ):
    session = app.session_interface.open_session(app, app.request_class(environ))
    return session is not None and session.get("role") == "staff"

app.wsgi_app = Wall(app.wsgi_app, under="/admin", allow=is_staff, missing="/nothing-here")
```

The wall stands before the application, and so before Flask has opened
the session: `allow` is given the request's environment, and opens the
session itself as above.

### Django

```python
# walls.py, in your project
from site_paths.django import wall

staff = wall(under="/admin", allow=lambda request: request.user.is_staff)
```

```python
# settings.py
MIDDLEWARE = [
    ...,
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "project.walls.staff",
    ...,
]
```

Put it after the middleware that says who is signed in. Django looks a
route up after its middleware has run. Whoever is not let in gets the
site's own page for a missing path, as Django makes it. Where Django
runs on ASGI, a decision that is not a coroutine is made in a thread.

### Options

| Option | |
| --- | --- |
| `under` | The start of the part: the path itself and everything below it |
| `match` | In place of `under`: a pattern for the paths to keep, such as `r"\.js\.map$"` |
| `allow` | Your decision. Only `True` lets a caller in: anything else, or an error, keeps the caller out. On ASGI, and on Django where it runs on ASGI, so does no answer in three seconds |
| `missing` | What your site answers for a path it does not have. For ASGI and WSGI: a path the site does not have, or an application that answers in its place; left out, a bare `404`. For Django: a function that returns the answer; left out, Django's own page for a missing path |

### What to know

- **A path is read as the most forgiving server would read it,** so no
  other spelling of it goes round: `/Admin//reports`, `/%61dmin/reports`
  and `/admin;v=1/reports` are all `/admin/reports`.
- **A path that enters the part and leaves it again by dots is kept
  too,** such as `/admin/../reports`: these frameworks find a route by
  the path as it is written. So is a path of more than 64 segments,
  wherever it leads.
- **Keep answers out of caches.** The bare `404` says `cache-control:
  private, no-store`. Your own page for a missing path should say so
  too, and so should what your staff are answered: a cache in between
  that keeps either gives it to whoever asks next.
- **On WSGI the decision is not cut short.** Give what `allow` asks a
  time of its own to answer in.
- **A wall does not hide what your site sends every browser.** A script
  that names a route has given it away. The check looks for that.
- **It does not stand before** anything your platform serves without
  asking your application, such as static files at a CDN.
- **It is no replacement for authorization.** It keeps the list of
  routes from strangers. What a signed-in caller may do is still your
  code's to decide.

## What it was tried on

Python 3.11 to 3.15, on every change. FastAPI on uvicorn, Flask on
gunicorn, and Django on gunicorn and on uvicorn, each asked by the
check as a stranger, a customer and the staff: without the wall the
check fails, with it the check passes. It reads a path by the same two
lists that the JavaScript package beside it is held to.

## License

Apache-2.0: see `LICENSE`.
