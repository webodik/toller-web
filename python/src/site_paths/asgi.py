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

from ._paths import Reading, decoded_once, read
from ._wall import KEPT_BY_NO_CACHE, NOTHING_THERE_BODY, NOTHING_THERE_HEADERS, NOTHING_THERE_STATUS, PATIENCE, Part, check_allow

Scope = MutableMapping[str, Any]
Receive = Callable[[], Awaitable[MutableMapping[str, Any]]]
Send = Callable[[MutableMapping[str, Any]], Awaitable[None]]
App = Callable[[Scope, Receive, Send], Awaitable[None]]


def _readings(scope: Scope) -> list[Reading]:
    """A request's path as it was sent, and as the server passes it on."""
    found = []
    raw = (scope.get("raw_path") or b"").split(b"?", 1)[0]
    if raw:
        found.append(read(raw))
    path = scope.get("path") or "/"
    found.append(read(decoded_once(path)))
    # An application that is mounted below another is given the rest of
    # the path with the start of it beside, or the whole path with that
    # start beside: which, depends on the server and its age. And its
    # owner may name a part from the top of the site or from where the
    # application is mounted. Each is a reading.
    root = scope.get("root_path") or ""
    if root:
        found.append(read(decoded_once(root + path)))
        if path.startswith(root):
            found.append(read(decoded_once(path[len(root) :] or "/")))
        if raw.startswith(root.encode()):
            found.append(read(raw[len(root.encode()) :] or b"/"))
    return found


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

    ``missing`` is what the site answers for a path it does not have. A
    path that the site does not have, such as ``"/nothing-here"``, has
    the application itself answer for that path. An ASGI application
    answers in the site's place. Left out, a bare 404 is answered, which
    may differ from the site's own and so show that something is kept
    here, though not what.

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
        missing: str | App | None = None,
        patience: float = PATIENCE,
    ) -> None:
        check_allow(allow)
        self._app = app
        self._part = Part(under, match)
        self._allow = allow
        self._missing = missing
        self._patience = patience

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] not in ("http", "websocket") or not self._part.covers(_readings(scope)):
            return await self._app(scope, receive, send)
        if await self._allows(scope):
            return await self._app(scope, receive, send)
        await self._refuse(scope, receive, send)

    async def _allows(self, scope: Scope) -> bool:
        try:
            answer = self._allow(scope)
            if inspect.isawaitable(answer):
                answer = await asyncio.wait_for(answer, self._patience)
            return answer is True
        except Exception:
            return False

    async def _refuse(self, scope: Scope, receive: Receive, send: Send) -> None:
        """Answers a caller who is kept out, whatever goes wrong in it."""
        if scope["type"] == "websocket":
            # Closed before it is accepted: the server refuses the
            # upgrade. The site's answer for a missing path is a page,
            # and the site is asked to open nothing for this caller.
            return await send({"type": "websocket.close", "code": 1000})
        started = False

        async def sending(message: MutableMapping[str, Any]) -> None:
            # Whoever made the answer, no cache between may keep it.
            nonlocal started
            started = True
            if message["type"] == "http.response.start":
                said = [(name, value) for name, value in message.get("headers", []) if name.lower() != b"cache-control"]
                said.append((KEPT_BY_NO_CACHE[0].encode(), KEPT_BY_NO_CACHE[1].encode()))
                message = {**message, "headers": said}
            await send(message)

        if isinstance(self._missing, str):
            # The application answers as for a path it does not have.
            elsewhere = dict(scope)
            elsewhere.update(path=self._missing, raw_path=self._missing.encode(), query_string=b"")
            return await self._app(elsewhere, receive, sending)
        if self._missing is not None:
            try:
                return await self._missing(scope, receive, sending)
            except Exception:
                if started:
                    raise
        headers = [(name.encode(), value.encode()) for name, value in NOTHING_THERE_HEADERS]
        headers.append((b"content-length", str(len(NOTHING_THERE_BODY)).encode()))
        await send({"type": "http.response.start", "status": NOTHING_THERE_STATUS, "headers": headers})
        await send({"type": "http.response.body", "body": b"" if scope.get("method") == "HEAD" else NOTHING_THERE_BODY})
