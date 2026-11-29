"""Measures what the package takes of a request, so that a site is not
made slower by it and a version is not slower than the one before.

    PYTHONPATH=src python bench/run.py

It measures the package that Python finds, by what the package gives a
site and by nothing inside it, so that a copy of this folder beside an
earlier version measures that one (``../../bench/compare.js``). Django
has to be installed.

The site behind a wall does nothing here: the time is the package's
own. Each case is run in batches of about ten milliseconds, and the
quickest batch is the time: whatever else the machine does makes a
batch slower and none quicker. It writes nanoseconds for one request.
"""

from __future__ import annotations

import asyncio
import json
import platform
from collections.abc import Callable
from time import perf_counter_ns
from typing import Any

import django
from django.conf import settings
from django.http import HttpResponse
from django.test import RequestFactory

from site_paths import asgi, wsgi
from site_paths.django import wall as django_wall

BATCH = 10_000_000
BATCHES = 20

# The requests a wall under /admin is asked. Two are written to cost a
# wall the most that an address can: escapes from end to end, and as
# many segments as a path is read to, each a long one.
ASKED = {
    "outside the part": "/products/42",
    "let in": "/admin/reports",
    "kept out": "/admin/reports",
    "outside, 8 KB of escapes": "/" + "%41" * 2700,
    "outside, 64 long segments": "/abcdefghijklmnopqrstuvwxyz012345" * 64,
}
QUERY = "page=2"
#: The cases that are asked of every wall. The two long addresses are
#: asked of the first alone: every wall reads a path in the same way.
OF_EVERY_WALL = ("outside the part", "let in", "kept out")

#: How often a request came to the site, which says that a case asked
#: what its name says: only whoever is kept out does not come there.
reached = [0]


def measured(batch: Callable[[int], int]) -> int:
    """Nanoseconds for one call, by the quickest of the batches."""
    times = 1
    while batch(times) < BATCH:
        times *= 2
    return round(min(batch(times) for _ in range(BATCHES)) / times)


def decoded(path: str) -> str:
    """A path as a server passes it on: its escapes read once."""
    from urllib.parse import unquote

    return unquote(path, errors="replace")


def for_asgi(loop: asyncio.AbstractEventLoop) -> dict[str, Callable[[int], int]]:
    """The wall for ASGI, asked as uvicorn asks an application."""

    async def the_site(scope: Any, receive: Any, send: Any) -> None:
        reached[0] += 1

    async def receive() -> dict[str, Any]:
        return {"type": "http.request", "body": b"", "more_body": False}

    async def send(message: Any) -> None:
        return None

    cases = {}
    for name, path in ASKED.items():
        kept = asgi.Wall(the_site, under="/admin", allow=lambda scope, name=name: name == "let in")
        scope = {
            "type": "http",
            "asgi": {"version": "3.0", "spec_version": "2.4"},
            "http_version": "1.1",
            "method": "GET",
            "scheme": "http",
            "path": decoded(path),
            "raw_path": path.encode(),
            "query_string": QUERY.encode(),
            "root_path": "",
            "headers": [(b"host", b"shop.example"), (b"cookie", b"session=4f1c0f0e2b7a4d6c9a1e5b3d8c7f6a50")],
            "client": ("203.0.113.7", 51234),
            "server": ("127.0.0.1", 8000),
        }

        async def asked(times: int, kept: Any = kept, scope: Any = scope) -> int:
            start = perf_counter_ns()
            for _ in range(times):
                await kept(scope, receive, send)
            return perf_counter_ns() - start

        cases[f"asgi: {name}"] = lambda times, asked=asked: loop.run_until_complete(asked(times))
    return cases


def for_wsgi() -> dict[str, Callable[[int], int]]:
    """The wall for WSGI, asked as gunicorn asks an application."""

    def the_site(environ: Any, start_response: Any) -> list[bytes]:
        reached[0] += 1
        return []

    def start_response(status: str, headers: Any, *more: Any) -> None:
        return None

    cases = {}
    for name in OF_EVERY_WALL:
        path = ASKED[name]
        kept = wsgi.Wall(the_site, under="/admin", allow=lambda environ, name=name: name == "let in")
        environ = {
            "REQUEST_METHOD": "GET",
            "SCRIPT_NAME": "",
            "PATH_INFO": decoded(path).encode().decode("latin-1"),
            "QUERY_STRING": QUERY,
            "RAW_URI": f"{path}?{QUERY}",
            "SERVER_NAME": "127.0.0.1",
            "SERVER_PORT": "8000",
            "SERVER_PROTOCOL": "HTTP/1.1",
            "HTTP_HOST": "shop.example",
            "HTTP_COOKIE": "session=4f1c0f0e2b7a4d6c9a1e5b3d8c7f6a50",
            "wsgi.url_scheme": "http",
        }

        def asked(times: int, kept: Any = kept, environ: Any = environ) -> int:
            start = perf_counter_ns()
            for _ in range(times):
                for _part in kept(environ, start_response):
                    pass
            return perf_counter_ns() - start

        cases[f"wsgi: {name}"] = asked
    return cases


def for_django() -> dict[str, Callable[[int], int]]:
    """The wall for Django, asked as Django asks its middleware.

    Whoever is kept out is answered with the page Django itself makes
    where no route is found, and the time is mostly Django's.
    """
    settings.configure(SECRET_KEY="of no use to anybody", ALLOWED_HOSTS=["*"], ROOT_URLCONF=__name__, MIDDLEWARE=[])
    django.setup()
    the_sites = HttpResponse("")

    def the_site(request: Any) -> HttpResponse:
        reached[0] += 1
        return the_sites

    cases = {}
    for name in OF_EVERY_WALL:
        kept = django_wall(under="/admin", allow=lambda request, name=name: name == "let in")(the_site)
        request = RequestFactory().get(f"{ASKED[name]}?{QUERY}")

        def asked(times: int, kept: Any = kept, request: Any = request) -> int:
            start = perf_counter_ns()
            for _ in range(times):
                kept(request)
            return perf_counter_ns() - start

        cases[f"django: {name}"] = asked
    return cases


#: The routes of the site that Django is given here: none.
urlpatterns: list[Any] = []

if __name__ == "__main__":
    took = {}
    with asyncio.Runner() as awaited:
        for name, batch in {**for_asgi(awaited.get_loop()), **for_wsgi(), **for_django()}.items():
            reached[0] = 0
            took[name] = measured(batch)
            if (reached[0] == 0) != name.endswith("kept out"):
                raise SystemExit(f"{name}: the request came to the site {reached[0]} times")
    print(json.dumps({"runtime": f"Python {platform.python_version()}", "cases": took}))
