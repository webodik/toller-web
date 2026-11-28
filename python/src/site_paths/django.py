"""A wall for Django.

    # walls.py, in the project
    from site_paths.django import wall

    staff = wall(under="/admin", allow=lambda request: request.user.is_staff)

    # settings.py
    MIDDLEWARE = [
        ...,
        "django.contrib.auth.middleware.AuthenticationMiddleware",
        "project.walls.staff",
        ...,
    ]

Put it after the middleware that says who is signed in. Django looks a
route up after its middleware has run, so the wall decides before any
route is found.
"""

from __future__ import annotations

import asyncio
import re
from collections.abc import Callable
from typing import Any

from asgiref.sync import iscoroutinefunction, sync_to_async
from django.http import Http404
from django.utils.decorators import sync_and_async_middleware

from ._paths import Reading, decoded_once, read
from ._wall import PATIENCE, Part, check_allow

#: Where a server keeps the address it was asked for, as it was written.
_AS_WRITTEN = ("RAW_URI", "REQUEST_URI")


def _readings(request: Any) -> list[Reading]:
    """A request's path as it was sent, and as Django passes it on."""
    found = [read(decoded_once(request.path)), read(decoded_once(request.path_info))]
    scope = getattr(request, "scope", None)
    if scope and scope.get("raw_path"):
        found.append(read(scope["raw_path"].split(b"?", 1)[0]))
    for name in _AS_WRITTEN:
        asked = request.META.get(name)
        if asked:
            target = asked.split("?", 1)[0]
            if "://" in target:
                target = "/" + target.split("://", 1)[1].partition("/")[2]
            found.append(read(target.encode("latin-1", "replace")))
    return found


def wall(
    *,
    under: str | None = None,
    match: str | re.Pattern[str] | None = None,
    allow: Callable[[Any], object],
    missing: Callable[[Any], Any] | None = None,
    patience: float = PATIENCE,
) -> Callable[[Callable[[Any], Any]], Callable[[Any], Any]]:
    """Makes a middleware that keeps a part of a Django site.

    ``under``, or ``match`` in its place, says which part.

    ``allow`` is the site's own decision: given Django's request, it
    answers ``True`` for a caller who is let in. Anything else and an
    error mean that the caller is not. Where Django runs on ASGI, a
    decision that is not a coroutine is made in a thread, as a decision
    that reads the database must be, and one that does not come in
    ``patience`` seconds means that the caller is not let in.

    ``missing`` is what the site answers for a path it does not have:
    given the request, it returns that answer. Left out, the site's own
    page for a missing path is answered, as Django makes it.
    """
    check_allow(allow)
    part = Part(under, match)

    def refuse(request: Any) -> Any:
        if missing is not None:
            try:
                return missing(request)
            except Exception:
                pass
        raise Http404

    @sync_and_async_middleware
    def middleware(get_response: Callable[[Any], Any]) -> Callable[[Any], Any]:
        if iscoroutinefunction(get_response):
            decide = allow if iscoroutinefunction(allow) else sync_to_async(allow, thread_sensitive=True)

            async def kept_awaited(request: Any) -> Any:
                if part.covers(_readings(request)):
                    try:
                        let_in = (await asyncio.wait_for(decide(request), patience)) is True
                    except Exception:
                        let_in = False
                    if not let_in:
                        return refuse(request)
                return await get_response(request)

            return kept_awaited

        def kept(request: Any) -> Any:
            if part.covers(_readings(request)):
                try:
                    let_in = allow(request) is True
                except Exception:
                    let_in = False
                if not let_in:
                    return refuse(request)
            return get_response(request)

        return kept

    return middleware
