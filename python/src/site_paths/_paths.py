"""How a path is read.

A wall compares a request's path with the part it keeps. Servers read a
path in more than one way, so the path is read as the most forgiving of
them would: escapes decoded, a backslash or a doubled slash as one
slash, what follows a semicolon in a segment left out, dots resolved,
the letters A to Z made small. Some servers take what follows a
semicolon for parameters of the segment and find the route without
them.

The reading is held to two lists that every implementation of it
shares, in ``tests/vectors``.
"""

from __future__ import annotations

from typing import NamedTuple

#: The most segments a path is read to. No site has a page deeper, and
#: reading on would cost time that whoever writes a long address decides.
DEEPEST = 64

_HEX = "0123456789abcdefABCDEF"
#: How many escapes of a path are read at once.
_AT_ONCE = 128
#: The byte that each escape names, by the two letters after its sign.
_NAMED = {(high + low).encode(): bytes((int(high + low, 16),)) for high in _HEX for low in _HEX}


class Reading(NamedTuple):
    """A path as it was read."""

    #: The path's plain form.
    plain: str
    #: Every place the path stands at on the way there, each the plain
    #: form of a start of it, and its plain form last. A server that
    #: does not resolve dots finds a route by the path as it is written,
    #: so ``/admin/../users`` stands in ``/admin`` to that server though
    #: its plain form is ``/users``.
    stood: tuple[str, ...]
    #: Whether the path has more segments than are read.
    deep: bool


def read(path: str | bytes, whole: bool = True) -> Reading:
    """Reads a path as it was asked for, escapes and all.

    A wall asks only where a path stands and whether it is deeper than
    paths are read: with ``whole`` false its segments are read no
    further than says that.
    """
    asked = path.encode("utf-8", "surrogatepass") if isinstance(path, str) else bytes(path)
    # A backslash and the letters A to Z are one byte each wherever they
    # stand, so they are read before the bytes are read as letters.
    # Bytes that are no letter read as the mark for one.
    merged = _unescaped(asked).replace(b"\\", b"/").lower().decode("utf-8", "replace")
    ends_in_slash = merged.endswith("/")
    slash = ends_in_slash
    # Where the path stands so far.
    place = ""
    stood: list[str] = []
    segments = 0
    for segment in merged.split("/"):
        piece = segment.partition(";")[0]
        if piece == "":
            continue
        segments += 1
        if not whole and segments > DEEPEST:
            break
        if piece == "." or piece == "..":
            if piece == "..":
                place = place[: max(place.rfind("/"), 0)]
            slash = True
        else:
            place += "/" + piece
            if segments <= DEEPEST:
                stood.append(place)
            slash = ends_in_slash
    plain = "/" if place == "" else place + "/" if slash else place
    if not stood or stood[-1] != plain:
        stood.append(plain)
    return Reading(plain, tuple(stood), segments > DEEPEST)


def _unescaped(asked: bytes) -> bytes:
    """A path's bytes with its escapes read: an escape is the byte it names.

    A sign that two letters of a number do not follow is itself.
    """
    before, sign, after = asked.partition(b"%")
    if not sign:
        return asked
    read = bytearray(before)
    more = True
    while more:
        # Each piece is what follows one sign. A path of nothing but
        # signs is cut into no more of them at once than this, so that
        # what holds them is no longer for a longer path: the last piece
        # of a full round is the rest of the path, for the round after.
        pieces = after.split(b"%", _AT_ONCE)
        more = len(pieces) > _AT_ONCE
        if more:
            after = pieces.pop()
        for piece in pieces:
            named = _NAMED.get(piece[:2])
            if named is None:
                read += b"%"
                read += piece
            else:
                read += named
                read += piece[2:]
    return bytes(read)


def plain(path: str | bytes) -> str:
    """A path as the most forgiving server would read it."""
    return read(path).plain


def decoded_once(path: str | bytes) -> bytes:
    """A path that a server has decoded already, as one that is read once.

    A percent sign in it is a percent sign that was asked for, and not
    the start of an escape: reading it as one would decode twice, and a
    path decoded twice may leave a part that the server finds it in.
    """
    asked = path.encode("utf-8", "surrogatepass") if isinstance(path, str) else bytes(path)
    return asked.replace(b"%", b"%25")
