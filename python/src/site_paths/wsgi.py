"""A wall for WSGI: Flask and whatever else speaks it.

    from site_paths.wsgi import Wall

    app.wsgi_app = Wall(app.wsgi_app, under="/admin", allow=lambda environ: is_staff(environ))

It stands before the application, and so before its routes. Its
decision is given the request's environment, which holds the cookies
and headers and nothing the application has worked out yet.
"""

from __future__ import annotations

import itertools
import re
from collections.abc import Callable, Iterable, Iterator
from typing import Any

from ._paths import Reading, decoded_once
from ._wall import (
    KEPT_BY_NO_CACHE,
    NOTHING_THERE_BODY,
    NOTHING_THERE_HEADERS,
    NOTHING_THERE_STATUS,
    UNDECIDED,
    Part,
    check_allow,
    check_missing,
    check_undecided,
    each_once,
    report,
)

Environ = dict[str, Any]
StartResponse = Callable[..., Any]
App = Callable[[Environ, StartResponse], Iterable[bytes]]

#: Where a server keeps the address it was asked for, as it was written.
_AS_WRITTEN = ("RAW_URI", "REQUEST_URI")


def _readings(environ: Environ) -> list[Reading]:
    """A request's path as it was sent, and as the server passes it on."""
    written: list[bytes] = []
    for name in _AS_WRITTEN:
        asked = environ.get(name)
        if asked:
            target = asked.split("?", 1)[0]
            # A proxy may be asked with the whole address.
            if "://" in target:
                target = "/" + target.split("://", 1)[1].partition("/")[2]
            written.append(target.encode("latin-1", "replace"))
    # The server has decoded these once, into bytes kept one to a letter.
    script = environ.get("SCRIPT_NAME", "").encode("latin-1", "replace")
    info = environ.get("PATH_INFO", "").encode("latin-1", "replace")
    spelled = [*written, decoded_once(script + info)]
    # An application that is mounted below another is given the rest of
    # the path, and its owner may name a part from the top of the site
    # or from where the application is mounted: each is a reading.
    if script:
        spelled.append(decoded_once(info))
        spelled.extend(target[len(script) :] or b"/" for target in written if target.startswith(script))
    return each_once(spelled)


def _close(answer: object) -> None:
    """Closes an answer that asks to be closed when it has been read."""
    close = getattr(answer, "close", None)
    if close is not None:
        close()


class _Begun:
    """An answer whose first part was read, to see that it began: that part, and then the rest."""

    def __init__(self, first: bytes, rest: Iterator[bytes], answer: Iterable[bytes]) -> None:
        self._parts = itertools.chain([first], rest)
        self._answer = answer

    def __iter__(self) -> Iterator[bytes]:
        return self._parts

    def close(self) -> None:
        _close(self._answer)


class Wall:
    """Keeps a part of a WSGI application from whoever is not let in.

    ``under``, or ``match`` in its place, says which part.

    ``allow`` is the site's own decision: given the request's
    environment, it answers ``True`` for a caller who is let in.
    Anything else and an error mean that the caller is not. It is not
    cut short: give what it asks a time of its own to answer in.

    ``missing`` is a WSGI application that answers a caller who is kept
    out, in place of the wall's own bare 404: the site's page for a path
    it does not have. A response or an HTTP exception of Werkzeug's is
    one. It is given the request's environment as it came, and is not
    the site: nothing that is kept out is passed on to the site. Where
    it fails or starts no answer, the bare 404 is answered.

    ``undecided`` is for a wall with a pattern: a WSGI application that
    answers where the decision could not be had, since ``allow`` failed,
    as a page that says to try again. Left out, such a caller is kept
    out as one who was not let in, and the owner of a record is
    answered that it is not there. It tells nothing of what is there
    only where ``allow`` fails alike for what is there and what is not.
    Where it fails or starts no answer, the caller is kept out.

    Whatever answers, the answer says that no cache may keep it.
    """

    def __init__(
        self,
        app: App,
        *,
        under: str | None = None,
        match: str | re.Pattern[str] | None = None,
        allow: Callable[[Environ], object],
        missing: App | None = None,
        undecided: App | None = None,
    ) -> None:
        check_allow(allow)
        check_missing(missing)
        self._app = app
        self._part = Part(under, match)
        check_undecided(undecided, self._part)
        self._allow = allow
        self._missing = missing
        self._undecided = undecided

    def __call__(self, environ: Environ, start_response: StartResponse) -> Iterable[bytes]:
        if not self._part.covers(_readings(environ)):
            return self._app(environ, start_response)
        let_in = self._allows(environ)
        if let_in is True:
            return self._app(environ, start_response)
        # A decision that could not be had is answered by the owner's
        # own answer for that, where there is one and it answers.
        if let_in is UNDECIDED and self._undecided is not None:
            answer = self._answered_by(self._undecided, "what answers where a decision could not be had", environ, start_response)
            if answer is not None:
                return answer
        return self._refuse(environ, start_response)

    def _allows(self, environ: Environ) -> object:
        """Whether the caller is let in: ``True``, ``False``, or that it could not be had."""
        try:
            return self._allow(environ) is True
        except Exception as failed:
            report(failed)
            return UNDECIDED

    def _answered_by(self, own: App, what: str, environ: Environ, start_response: StartResponse) -> Iterable[bytes] | None:
        """Has an application of the owner's answer: its answer, or nothing where it gave none.

        Whoever made the answer, no cache between may keep it. What
        fails before it has started an answer, and what starts none, is
        written to the site's log.
        """
        started = False

        def starting(status: str, said: list[tuple[str, str]], *more: Any) -> Any:
            nonlocal started
            started = True
            kept = [(name, value) for name, value in said if name.lower() != "cache-control"]
            return start_response(status, [*kept, KEPT_BY_NO_CACHE], *more)

        answer: Iterable[bytes] = ()
        try:
            answer = own(environ, starting)
            # An application may start its answer only as the first
            # part of it is asked for, so that part is asked for.
            rest = iter(answer)
            first = next(rest, b"")
        except Exception as failed:
            if started:
                raise
            report(failed)
        else:
            if started:
                return _Begun(first, rest, answer)
            report(RuntimeError(f"{what} started no answer"))
        _close(answer)
        return None

    def _refuse(self, environ: Environ, start_response: StartResponse) -> Iterable[bytes]:
        """Answers a caller who is kept out, whatever goes wrong in it."""
        if self._missing is not None:
            answer = self._answered_by(self._missing, "what answers a caller who is kept out", environ, start_response)
            if answer is not None:
                return answer
        headers = [*NOTHING_THERE_HEADERS, ("content-length", str(len(NOTHING_THERE_BODY)))]
        start_response(f"{NOTHING_THERE_STATUS} Not Found", headers)
        return [b"" if environ.get("REQUEST_METHOD") == "HEAD" else NOTHING_THERE_BODY]
