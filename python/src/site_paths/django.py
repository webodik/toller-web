"""A wall for Django.

    # walls.py, in the project
    from site_paths.django import wall

    staff = wall(under="/admin", allow=lambda request: request.user.is_staff)

    # settings.py
    MIDDLEWARE = [
        "django.middleware.security.SecurityMiddleware",
        "django.contrib.sessions.middleware.SessionMiddleware",
        "django.contrib.auth.middleware.AuthenticationMiddleware",
        "project.walls.staff",
        "django.middleware.common.CommonMiddleware",
        ...,
    ]

Put it after the middleware that says who is signed in, and before
Django's `CommonMiddleware` and `LocaleMiddleware`. Django looks a route
up after its middleware has run, so the wall decides before any route
is found. Those two look at an answer that nothing is there, and
redirect where the path with a slash, or with a language before it, is
a route: above the wall they would do so for a route that is there and
not for a name that is not, which tells the two apart. A wall that
finds either above itself does not start.
"""

from __future__ import annotations

import asyncio
import re
from collections.abc import Callable
from typing import Any

from asgiref.sync import iscoroutinefunction, sync_to_async
from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from django.core.handlers.exception import response_for_exception
from django.http import Http404
from django.middleware.common import CommonMiddleware
from django.middleware.locale import LocaleMiddleware
from django.utils.decorators import sync_and_async_middleware
from django.utils.module_loading import import_string

from ._paths import Reading, decoded_once
from ._wall import KEPT_BY_NO_CACHE, PATIENCE, Part, check_allow, check_missing, each_once, report

#: Where a server keeps the address it was asked for, as it was written.
_AS_WRITTEN = ("RAW_URI", "REQUEST_URI")


def _readings(request: Any) -> list[Reading]:
    """A request's path as it was sent, and as Django passes it on."""
    spelled = [decoded_once(request.path), decoded_once(request.path_info)]
    scope = getattr(request, "scope", None)
    if scope and scope.get("raw_path"):
        spelled.append(scope["raw_path"].split(b"?", 1)[0])
    for name in _AS_WRITTEN:
        asked = request.META.get(name)
        if asked:
            target = asked.split("?", 1)[0]
            if "://" in target:
                target = "/" + target.split("://", 1)[1].partition("/")[2]
            spelled.append(target.encode("latin-1", "replace"))
    return each_once(spelled)


def _check_order(this: object) -> None:
    """Refuses to start below middleware that would redirect the wall's answer.

    Where the wall is in the settings by another name than its own,
    nothing can be said of what is above it.
    """
    above = []
    for name in settings.MIDDLEWARE:
        try:
            found = import_string(name)
        except ImportError:
            continue
        if found is this:
            break
        above.append((name, found))
    else:
        return
    for name, found in above:
        if isinstance(found, type) and issubclass(found, (CommonMiddleware, LocaleMiddleware)):
            raise ImproperlyConfigured(
                f"{name} is above a wall in MIDDLEWARE. It redirects an answer that nothing is there "
                "where the path with a slash, or with a language before it, is a route, which would tell "
                "a route that is there from a name that is not. Put the wall above it."
            )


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

    Whatever answers, the answer says that no cache may keep it.
    """
    check_allow(allow)
    check_missing(missing)
    part = Part(under, match)

    def refuse(request: Any) -> Any:
        """Answers a caller who is kept out, whatever goes wrong in it."""
        answer = None
        if missing is not None:
            try:
                answer = missing(request)
            except Exception as failed:
                report(failed)
                answer = None
        if answer is None:
            # The page Django itself makes where no route is found.
            answer = response_for_exception(request, Http404())
        answer.headers[KEPT_BY_NO_CACHE[0]] = KEPT_BY_NO_CACHE[1]
        return answer

    @sync_and_async_middleware
    def middleware(get_response: Callable[[Any], Any]) -> Callable[[Any], Any]:
        _check_order(middleware)
        if iscoroutinefunction(get_response):
            decide = allow if iscoroutinefunction(allow) else sync_to_async(allow, thread_sensitive=True)

            async def kept_awaited(request: Any) -> Any:
                if part.covers(_readings(request)):
                    try:
                        let_in = (await asyncio.wait_for(decide(request), patience)) is True
                    except Exception as failed:
                        report(failed)
                        let_in = False
                    if not let_in:
                        # Django's page is made as Django makes any, in a thread.
                        return await sync_to_async(refuse, thread_sensitive=False)(request)
                return await get_response(request)

            return kept_awaited

        def kept(request: Any) -> Any:
            if part.covers(_readings(request)):
                try:
                    let_in = allow(request) is True
                except Exception as failed:
                    report(failed)
                    let_in = False
                if not let_in:
                    return refuse(request)
            return get_response(request)

        return kept

    return middleware
