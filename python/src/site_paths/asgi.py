"""A wall for ASGI: Starlette, FastAPI and whatever else speaks it.

    from site_paths.asgi import Wall

    app.add_middleware(Wall, under="/admin", allow=lambda scope: is_staff(scope))

Put it where it runs after whatever says who is signed in and before
the routes. In Starlette and FastAPI the middleware that is added last
runs first, so add the wall before the session's or the sign-in's.
"""

from __future__ import annotations

import asyncio
import inspect
import re
from collections.abc import Awaitable, Callable, MutableMapping
from typing import Any

from ._paths import Reading, decoded_once, read
from ._wall import NOTHING_THERE_BODY, NOTHING_THERE_HEADERS, NOTHING_THERE_STATUS, PATIENCE, Part, check_allow

Scope = MutableMapping[str, Any]
Receive = Callable[[], Awaitable[MutableMapping[str, Any]]]
Send = Callable[[MutableMapping[str, Any]], Awaitable[None]]
App = Callable[[Scope, Receive, Send], Awaitable[None]]


def _readings(scope: Scope) -> list[Reading]:
    """A request's path as it was sent, and as the server passes it on."""
    found = []
    raw = scope.get("raw_path")
    if raw:
        found.append(read(raw.split(b"?", 1)[0]))
    path = scope.get("path") or "/"
    found.append(read(decoded_once(path)))
    # An application that is mounted below another may be given only the
    # rest of the path, with the start of it beside.
    root = scope.get("root_path") or ""
    if root:
        found.append(read(decoded_once(root + path)))
    return found


class Wall:
    """Keeps a part of an ASGI application from whoever is not let in.

    ``under``, or ``match`` in its place, says which part.

    ``allow`` is the site's own decision: given the connection's scope,
    it answers ``True`` for a caller who is let in, at once or when
    awaited. Anything else, an error, and an answer that does not come
    in ``patience`` seconds all mean that the caller is not.

    ``missing`` is what the site answers for a path it does not have. A
    path that the site does not have, such as ``"/nothing-here"``, has
    the application itself answer for that path. An ASGI application
    answers in the site's place. Left out, a bare 404 is answered, which
    may differ from the site's own and so show that something is kept
    here, though not what.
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
        if isinstance(self._missing, str):
            # The application answers as for a path it does not have.
            elsewhere = dict(scope)
            elsewhere.update(path=self._missing, raw_path=self._missing.encode(), query_string=b"")
            return await self._app(elsewhere, receive, send)
        started = False

        async def sending(message: MutableMapping[str, Any]) -> None:
            nonlocal started
            started = True
            await send(message)

        if self._missing is not None:
            try:
                return await self._missing(scope, receive, sending)
            except Exception:
                if started:
                    raise
        if scope["type"] == "websocket":
            # Closed before it is accepted: the server refuses the upgrade.
            return await send({"type": "websocket.close", "code": 1000})
        headers = [(name.encode(), value.encode()) for name, value in NOTHING_THERE_HEADERS]
        headers.append((b"content-length", str(len(NOTHING_THERE_BODY)).encode()))
        await send({"type": "http.response.start", "status": NOTHING_THERE_STATUS, "headers": headers})
        await send({"type": "http.response.body", "body": b"" if scope.get("method") == "HEAD" else NOTHING_THERE_BODY})
