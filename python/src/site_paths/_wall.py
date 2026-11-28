"""What every wall shares: the part it keeps, and its bare answer."""

from __future__ import annotations

import re
from collections.abc import Iterable

from ._paths import Reading, read

#: Seconds a decision may take before the caller is kept out.
PATIENCE = 3.0

#: What every answer to a caller who is kept out says of caches,
#: whoever made the answer: no cache between may keep it. It would be
#: given to whoever asks next, the staff among them.
KEPT_BY_NO_CACHE = ("cache-control", "private, no-store")

#: A bare answer that nothing is there.
NOTHING_THERE_STATUS = 404
NOTHING_THERE_HEADERS = (("content-type", "text/plain; charset=utf-8"), KEPT_BY_NO_CACHE)
NOTHING_THERE_BODY = b"Not Found\n"


class Part:
    """The part of a site that a wall keeps.

    ``under`` is the start of the part: the path itself and everything
    below it, however a request spells it. ``match`` is a pattern for
    the paths that are kept, in its place, tried on the plain form.
    """

    def __init__(self, under: str | None = None, match: str | re.Pattern[str] | None = None) -> None:
        if (under is None) == (match is None):
            raise TypeError("a wall keeps what is under a path, or what fits a pattern")
        self._base = None if under is None else read(under).plain.rstrip("/")
        self._pattern = None if match is None else re.compile(match)

    def _holds(self, path: str) -> bool:
        if self._pattern is not None:
            return self._pattern.search(path) is not None
        return path == self._base or path.startswith(f"{self._base}/")

    def covers(self, readings: Iterable[Reading]) -> bool:
        """Whether a request is in the part.

        Its path stands there at some point, in some reading of it, or
        is deeper than a path is read.
        """
        return any(one.deep or any(self._holds(place) for place in one.stood) for one in readings)


def check_allow(allow: object) -> None:
    """A wall needs the site's own decision of who is let in."""
    if not callable(allow):
        raise TypeError("a wall needs the site's own decision of who is let in")


def check_missing(missing: object) -> None:
    """What answers a caller who is kept out is the owner's to call, and no path of the site's.

    A wall passes nothing that is kept out on to the site. A site that
    is asked for another path in its place may find the route by what
    it kept of the first.
    """
    if missing is not None and not callable(missing):
        raise TypeError("what answers a caller who is kept out is called, and is no path: a wall passes nothing that is kept out on to the site")


def each_once(spelled: Iterable[bytes]) -> list[Reading]:
    """Reads each spelling of a request's path once. Mostly they are one."""
    return [read(one) for one in dict.fromkeys(spelled)]
