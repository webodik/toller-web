"""What every wall shares: the part it keeps, and its bare answer."""

from __future__ import annotations

import logging
import re
from collections.abc import Iterable

from ._paths import Reading, read

#: Where what goes wrong in a wall's owner's code is written.
_LOG = logging.getLogger("site_paths")

#: Seconds a decision may take before the caller is kept out.
PATIENCE = 3.0

#: What a decision is where it could not be had: it failed, or did not
#: come in time.
UNDECIDED = object()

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
    the paths that are kept, in its place, tried on the plain form in
    either case.
    """

    def __init__(self, under: str | None = None, match: str | re.Pattern[str] | None = None) -> None:
        if (under is None) == (match is None):
            raise TypeError("a wall keeps what is under a path, or what fits a pattern")
        # A setting that was read from nowhere names nothing, and would
        # keep the whole of a site.
        if under is not None and not under.strip():
            raise ValueError("the start of a wall's part names nothing: the whole of a site is `/`")
        if match is not None and not (match if isinstance(match, str) else match.pattern).strip():
            raise ValueError("the pattern of a wall names nothing: the whole of a site is under `/`")
        self._base = None if under is None else read(under).plain.rstrip("/")
        self._below = f"{self._base}/"
        # A path is read in small letters, so a pattern is tried in
        # either case: one with a capital would fit nothing as it is
        # written, and its wall would keep nothing.
        self._pattern = None
        if match is not None:
            text, flags = (match, 0) if isinstance(match, str) else (match.pattern, match.flags)
            self._pattern = re.compile(text, flags | re.IGNORECASE)

    @property
    def by_pattern(self) -> bool:
        """Whether the part is what fits a pattern, and not what is under a path."""
        return self._pattern is not None

    def _holds(self, path: str) -> bool:
        if self._pattern is not None:
            return self._pattern.search(path) is not None
        return path == self._base or path.startswith(self._below)

    def covers(self, readings: Iterable[Reading]) -> bool:
        """Whether a request is in the part.

        Its path stands there at some point, in some reading of it, or
        is deeper than a path is read.
        """
        for one in readings:
            if one.deep:
                return True
            for place in one.stood:
                if self._holds(place):
                    return True
        return False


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


def check_undecided(undecided: object, part: Part) -> None:
    """What answers where a decision could not be had is the owner's to call, for a wall with a pattern.

    A decision could not be had where it failed, or did not come in
    time. Left out, such a caller is kept out as one who was not let
    in, and the owner of a record is answered that it is not there.
    Under a part an answer of its own would say that the part is kept.
    """
    if undecided is None:
        return
    if not callable(undecided):
        raise TypeError("what answers where a wall's decision could not be had is called, and is no path")
    if not part.by_pattern:
        raise TypeError(
            "an answer for a decision that could not be had is for a wall with a pattern: under a part it would say that the part is kept"
        )


def each_once(spelled: Iterable[bytes]) -> list[Reading]:
    """Reads each spelling of a request's path once, and no more of it than a wall asks. Mostly they are one."""
    return [read(one, whole=False) for one in dict.fromkeys(spelled)]


def report(failed: BaseException) -> None:
    """Writes what went wrong in the owner's code to the site's log.

    A mistake in a decision keeps everybody out, the staff among them:
    it is not to do so unseen.
    """
    _LOG.error("A wall went on without its owner's code, which failed: %r", failed, exc_info=failed)
