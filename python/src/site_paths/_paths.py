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

_SMALL = {ord(letter): ord(letter.lower()) for letter in "ABCDEFGHIJKLMNOPQRSTUVWXYZ"}
_HEX = frozenset(b"0123456789abcdefABCDEF")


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
    # The path's bytes: an escape is the byte it names.
    decoded = bytearray()
    at = 0
    while at < len(asked):
        if asked[at] == 0x25 and len(asked) - at >= 3 and asked[at + 1] in _HEX and asked[at + 2] in _HEX:
            decoded.append(int(asked[at + 1 : at + 3], 16))
            at += 3
        else:
            decoded.append(asked[at])
            at += 1
    merged = decoded.decode("utf-8", "replace").replace("\\", "/").translate(_SMALL)
    kept: list[str] = []
    stood: list[str] = []
    segments = 0
    ends_in_slash = merged.endswith("/")
    slash = ends_in_slash
    for segment in merged.split("/"):
        piece = segment.split(";", 1)[0]
        if piece == "":
            continue
        segments += 1
        if not whole and segments > DEEPEST:
            break
        if piece in (".", ".."):
            if piece == ".." and kept:
                kept.pop()
            slash = True
        else:
            kept.append(piece)
            if segments <= DEEPEST:
                stood.append("/" + "/".join(kept))
            slash = ends_in_slash
    plain = "/" + "/".join(kept) + ("/" if kept and slash else "")
    stood.append(plain)
    return Reading(plain, tuple(stood), segments > DEEPEST)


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
