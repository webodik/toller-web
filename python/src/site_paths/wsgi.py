"""A wall for WSGI: Flask and whatever else speaks it.

    from site_paths.wsgi import Wall

    app.wsgi_app = Wall(app.wsgi_app, under="/admin", allow=lambda environ: is_staff(environ))

It stands before the application, and so before its routes. Its
decision is given the request's environment, which holds the cookies
and headers and nothing the application has worked out yet.
"""

from __future__ import annotations

import re
from collections.abc import Callable, Iterable
from typing import Any

from ._paths import Reading, decoded_once, read
from ._wall import KEPT_BY_NO_CACHE, NOTHING_THERE_BODY, NOTHING_THERE_HEADERS, NOTHING_THERE_STATUS, Part, check_allow

Environ = dict[str, Any]
StartResponse = Callable[..., Any]
App = Callable[[Environ, StartResponse], Iterable[bytes]]

#: Where a server keeps the address it was asked for, as it was written.
_AS_WRITTEN = ("RAW_URI", "REQUEST_URI")


def _readings(environ: Environ) -> list[Reading]:
    """A request's path as it was sent, and as the server passes it on."""
    found: list[Reading] = []
    written: list[bytes] = []
    for name in _AS_WRITTEN:
        asked = environ.get(name)
        if asked:
            target = asked.split("?", 1)[0]
            # A proxy may be asked with the whole address.
            if "://" in target:
                target = "/" + target.split("://", 1)[1].partition("/")[2]
            written.append(target.encode("latin-1", "replace"))
    found.extend(read(target) for target in written)
    # The server has decoded these once, into bytes kept one to a letter.
    script = environ.get("SCRIPT_NAME", "").encode("latin-1", "replace")
    info = environ.get("PATH_INFO", "").encode("latin-1", "replace")
    found.append(read(decoded_once(script + info)))
    # An application that is mounted below another is given the rest of
    # the path, and its owner may name a part from the top of the site
    # or from where the application is mounted: each is a reading.
    if script:
        found.append(read(decoded_once(info)))
        found.extend(read(target[len(script) :] or b"/") for target in written if target.startswith(script))
    return found


class Wall:
    """Keeps a part of a WSGI application from whoever is not let in.

    ``under``, or ``match`` in its place, says which part.

    ``allow`` is the site's own decision: given the request's
    environment, it answers ``True`` for a caller who is let in.
    Anything else and an error mean that the caller is not. It is not
    cut short: give what it asks a time of its own to answer in.

    ``missing`` is what the site answers for a path it does not have. A
    path that the site does not have, such as ``"/nothing-here"``, has
    the application itself answer for that path. A WSGI application
    answers in the site's place. Left out, a bare 404 is answered, which
    may differ from the site's own and so show that something is kept
    here, though not what.

    Whatever answers, the answer says that no cache may keep it.
    """

    def __init__(
        self,
        app: App,
        *,
        under: str | None = None,
        match: str | re.Pattern[str] | None = None,
        allow: Callable[[Environ], object],
        missing: str | App | None = None,
    ) -> None:
        check_allow(allow)
        self._app = app
        self._part = Part(under, match)
        self._allow = allow
        self._missing = missing

    def __call__(self, environ: Environ, start_response: StartResponse) -> Iterable[bytes]:
        if not self._part.covers(_readings(environ)) or self._allows(environ):
            return self._app(environ, start_response)
        return self._refuse(environ, start_response)

    def _allows(self, environ: Environ) -> bool:
        try:
            return self._allow(environ) is True
        except Exception:
            return False

    def _refuse(self, environ: Environ, start_response: StartResponse) -> Iterable[bytes]:
        """Answers a caller who is kept out, whatever goes wrong in it."""
        started = False

        def starting(status: str, said: list[tuple[str, str]], *more: Any) -> Any:
            # Whoever made the answer, no cache between may keep it.
            nonlocal started
            started = True
            kept = [(name, value) for name, value in said if name.lower() != "cache-control"]
            return start_response(status, [*kept, KEPT_BY_NO_CACHE], *more)

        if isinstance(self._missing, str):
            # The application answers as for a path it does not have.
            elsewhere = dict(environ)
            elsewhere.update(PATH_INFO=self._missing, QUERY_STRING="")
            for name in _AS_WRITTEN:
                if name in elsewhere:
                    elsewhere[name] = self._missing
            return self._app(elsewhere, starting)
        if self._missing is not None:
            try:
                return self._missing(environ, starting)
            except Exception:
                if started:
                    raise
        headers = [*NOTHING_THERE_HEADERS, ("content-length", str(len(NOTHING_THERE_BODY)))]
        start_response(f"{NOTHING_THERE_STATUS} Not Found", headers)
        return [b"" if environ.get("REQUEST_METHOD") == "HEAD" else NOTHING_THERE_BODY]
