"""A wall for ASGI: Starlette, FastAPI and whatever else speaks it.

    from site_paths.asgi import Wall

    app.add_middleware(Wall, under="/admin", allow=lambda scope: is_staff(scope))

Put it where it runs after whatever says who is signed in and before
the routes. In Starlette and FastAPI the middleware that is added last
runs first, so add the wall before the session's or the sign-in's.

A wall keeps what a request asks for. It does not keep what the site
publishes of itself: FastAPI lists every route in `/openapi.json` to
whoever asks, unless the routes of the part are left out of it.
"""

from __future__ import annotations

import asyncio
import inspect
import re
from collections.abc import Awaitable, Callable, MutableMapping
from typing import Any

from ._paths import Reading, decoded_once
from ._wall import (
    KEPT_BY_NO_CACHE,
    NOTHING_THERE_BODY,
    NOTHING_THERE_HEADERS,
    NOTHING_THERE_STATUS,
    PATIENCE,
    UNDECIDED,
    Part,
    check_allow,
    check_missing,
    check_undecided,
    each_once,
    report,
)

Scope = MutableMapping[str, Any]
Receive = Callable[[], Awaitable[MutableMapping[str, Any]]]
Send = Callable[[MutableMapping[str, Any]], Awaitable[None]]
App = Callable[[Scope, Receive, Send], Awaitable[None]]


def _readings(scope: Scope) -> list[Reading]:
    """A request's path as it was sent, and as the server passes it on."""
    raw = (scope.get("raw_path") or b"").split(b"?", 1)[0]
    path = scope.get("path") or "/"
    spelled = [raw] if raw else []
    spelled.append(decoded_once(path))
    # An application that is mounted below another is given the rest of
    # the path with the start of it beside, or the whole path with that
    # start beside: which, depends on the server and its age. And its
    # owner may name a part from the top of the site or from where the
    # application is mounted. Each is a reading.
    root = scope.get("root_path") or ""
    if root:
        spelled.append(decoded_once(root + path))
        if path.startswith(root):
            spelled.append(decoded_once(path[len(root) :] or "/"))
        if raw.startswith(root.encode()):
            spelled.append(raw[len(root.encode()) :] or b"/")
    return each_once(spelled)


class Wall:
    """Keeps a part of an ASGI application from whoever is not let in.

    ``under``, or ``match`` in its place, says which part.

    ``allow`` is the site's own decision: given the connection's scope,
    it answers ``True`` for a caller who is let in, at once or when
    awaited. Anything else and an error mean that the caller is not. So
    does a decision that is awaited and does not come in ``patience``
    seconds. One that answers at once is not cut short, and holds every
    other request up while it runs: have it read only what the
    connection carries already, and await whatever asks elsewhere.

    ``missing`` is an ASGI application that answers a caller who is kept
    out, in place of the wall's own bare 404: the site's page for a path
    it does not have. A response of Starlette's is one. It is given the
    connection as it came, and is not the site: nothing that is kept out
    is passed on to the site. Where it fails or sends nothing, the bare
    404 is answered.

    ``undecided`` is for a wall with a pattern: an ASGI application that
    answers where the decision could not be had, since ``allow`` failed
    or did not come in time, as a page that says to try again. Left out,
    such a caller is kept out as one who was not let in, and the owner
    of a record is answered that it is not there. It tells nothing of
    what is there only where ``allow`` fails alike for what is there and
    what is not. Where it fails or sends nothing, the caller is kept
    out.

    Whatever answers, the answer says that no cache may keep it. A
    websocket in the part is closed before it is accepted.
    """

    def __init__(
        self,
        app: App,
        *,
        under: str | None = None,
        match: str | re.Pattern[str] | None = None,
        allow: Callable[[Scope], object],
        missing: App | None = None,
        undecided: App | None = None,
        patience: float = PATIENCE,
    ) -> None:
        check_allow(allow)
        check_missing(missing)
        self._app = app
        self._part = Part(under, match)
        check_undecided(undecided, self._part)
        self._allow = allow
        self._missing = missing
        self._undecided = undecided
        self._patience = patience

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] not in ("http", "websocket") or not self._part.covers(_readings(scope)):
            return await self._app(scope, receive, send)
        let_in = await self._allows(scope)
        if let_in is True:
            return await self._app(scope, receive, send)
        # A decision that could not be had is answered by the owner's
        # own answer for that, where there is one and it answers. A
        # websocket is closed as ever: that answer is a page.
        if let_in is UNDECIDED and scope["type"] == "http" and self._undecided is not None:
            if await self._answered_by(self._undecided, "what answers where a decision could not be had", scope, receive, send):
                return
        await self._refuse(scope, receive, send)

    async def _allows(self, scope: Scope) -> object:
        """Whether the caller is let in: ``True``, ``False``, or that it could not be had."""
        try:
            answer = self._allow(scope)
            if inspect.isawaitable(answer):
                answer = await asyncio.wait_for(answer, self._patience)
            return answer is True
        except Exception as failed:
            report(failed)
            return UNDECIDED

    async def _answered_by(self, own: App, what: str, scope: Scope, receive: Receive, send: Send) -> bool:
        """Has an application of the owner's answer, and says whether it did.

        Whoever made the answer, no cache between may keep it. What
        fails before it has sent anything, and what sends nothing, is
        written to the site's log.
        """
        started = False

        async def sending(message: MutableMapping[str, Any]) -> None:
            nonlocal started
            started = True
            if message["type"] == "http.response.start":
                said = [(name, value) for name, value in message.get("headers", []) if name.lower() != b"cache-control"]
                said.append((KEPT_BY_NO_CACHE[0].encode(), KEPT_BY_NO_CACHE[1].encode()))
                message = {**message, "headers": said}
            await send(message)

        try:
            await own(scope, receive, sending)
        except Exception as failed:
            if started:
                raise
            report(failed)
        else:
            if not started:
                report(RuntimeError(f"{what} sent no answer"))
        return started

    async def _refuse(self, scope: Scope, receive: Receive, send: Send) -> None:
        """Answers a caller who is kept out, whatever goes wrong in it."""
        if scope["type"] == "websocket":
            # Closed before it is accepted: the server refuses the
            # upgrade. The site's answer for a missing path is a page,
            # and the site is asked to open nothing for this caller.
            return await send({"type": "websocket.close", "code": 1000})
        if self._missing is not None:
            if await self._answered_by(self._missing, "what answers a caller who is kept out", scope, receive, send):
                return
        headers = [(name.encode(), value.encode()) for name, value in NOTHING_THERE_HEADERS]
        headers.append((b"content-length", str(len(NOTHING_THERE_BODY)).encode()))
        await send({"type": "http.response.start", "status": NOTHING_THERE_STATUS, "headers": headers})
        await send({"type": "http.response.body", "body": b"" if scope.get("method") == "HEAD" else NOTHING_THERE_BODY})
