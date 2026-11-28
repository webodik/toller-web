"""The wall before an ASGI application."""

import asyncio
import json
import unittest
from urllib.parse import unquote_to_bytes

from site_paths.asgi import Wall

from . import VECTORS



async def site(scope, receive, send):
    """A small site: it says which path it was asked for, and has no page at /nothing-here."""
    if scope["type"] == "websocket":
        return await send({"type": "websocket.accept"})
    missing = scope["path"] == "/nothing-here"
    body = b"no such page" if missing else b"site " + scope["path"].encode()
    await send({"type": "http.response.start", "status": 404 if missing else 200, "headers": [(b"x-powered-by", b"the site")]})
    await send({"type": "http.response.body", "body": body})


def asked(app, raw, *, method="GET", kind="http", decoded=True, **more):
    """Asks an application as a server would, and gives what it sent."""
    sent = []

    async def receive():
        return {"type": "http.request", "body": b"", "more_body": False}

    async def send(message):
        sent.append(message)

    # A server gives the path decoded, and as it was written beside.
    path = unquote_to_bytes(raw).decode("utf-8", "replace")
    scope = {"type": kind, "method": method, "path": path, "query_string": b"", "headers": [], **more}
    if decoded:
        scope["raw_path"] = raw.encode()
    asyncio.run(app(scope, receive, send))
    return sent


def answer(sent):
    """The status, the headers and the body of what was sent."""
    headers = {name.decode(): value.decode() for name, value in sent[0]["headers"]}
    return sent[0]["status"], headers, b"".join(message.get("body", b"") for message in sent[1:])


def nobody(scope):
    return False


class Asgi(unittest.TestCase):
    def test_whoever_is_not_let_in_is_answered_alike_for_every_path_of_the_part(self):
        listed = json.loads((VECTORS / "wall.json").read_text("utf-8"))
        for part in listed["parts"]:
            kept = Wall(site, under=part["under"], allow=nobody)
            for path in part["kept"]:
                status, headers, body = answer(asked(kept, path))
                self.assertEqual((status, body), (404, b"Not Found\n"), f"{part['under']} keeps {path}")
                self.assertEqual(headers["cache-control"], "private, no-store")
            for path in part["left"]:
                self.assertEqual(answer(asked(kept, path))[0], 200, f"{part['under']} leaves {path}")

    def test_only_true_lets_a_caller_in_at_once_or_when_awaited(self):
        async def in_time(scope):
            return True

        async def late(scope):
            await asyncio.sleep(1)
            return True

        def failing(scope):
            raise RuntimeError("the session store is down")

        for allow, let_in in ((lambda scope: True, True), (in_time, True), (lambda scope: 1, False), (lambda scope: None, False), (failing, False), (late, False)):
            kept = Wall(site, under="/admin", allow=allow, patience=0.05)
            self.assertEqual(answer(asked(kept, "/admin/users"))[0], 200 if let_in else 404)
        with self.assertRaises(TypeError):
            Wall(site, under="/admin", allow=None)

    def test_the_decision_is_given_what_the_connection_carries(self):
        staff = lambda scope: dict(scope["headers"]).get(b"x-signed-in-as") == b"staff"
        kept = Wall(site, under="/admin", allow=staff)
        self.assertEqual(answer(asked(kept, "/admin/users", headers=[(b"x-signed-in-as", b"staff")]))[2], b"site /admin/users")
        self.assertEqual(answer(asked(kept, "/admin/users", headers=[(b"x-signed-in-as", b"customer")]))[0], 404)

    def test_the_sites_own_answer_for_a_missing_path_is_given_where_one_is_named(self):
        # A path the site does not have: the site answers for it, and so
        # alike for a route that is there and one that is not.
        kept = Wall(site, under="/admin", allow=nobody, missing="/nothing-here")
        there, not_there = answer(asked(kept, "/admin/users")), answer(asked(kept, "/admin/qzvkp"))
        self.assertEqual(there, (404, {"x-powered-by": "the site", "cache-control": "private, no-store"}, b"no such page"))
        self.assertEqual(there, not_there)

        # An application that answers in the site's place, and one that
        # fails. Whatever the site's answer says of a cache, no cache
        # between may keep what a caller who was kept out got: it would
        # be given to whoever asks next, the staff among them.
        async def own(scope, receive, send):
            await send({"type": "http.response.start", "status": 404, "headers": [(b"x-made-by", b"the owner"), (b"Cache-Control", b"public, max-age=60")]})
            await send({"type": "http.response.body", "body": b"nothing here"})

        async def failing(scope, receive, send):
            raise RuntimeError("the page could not be made")

        status, headers, body = answer(asked(Wall(site, under="/admin", allow=nobody, missing=own), "/admin/users"))
        self.assertEqual((body, headers), (b"nothing here", {"x-made-by": "the owner", "cache-control": "private, no-store"}))
        self.assertEqual(answer(asked(Wall(site, under="/admin", allow=nobody, missing=failing), "/admin/users"))[2], b"Not Found\n")

    def test_a_path_is_read_as_written_and_as_the_server_passes_it_on(self):
        kept = Wall(site, under="/admin", allow=nobody)
        # A server that says nothing of how the path was written.
        self.assertEqual(answer(asked(kept, "/admin/../users", decoded=False))[0], 404)
        # An application mounted below another is given the rest of the
        # path, or the whole of it with the start it is mounted under
        # beside. A part is kept whether it is named from the top of the
        # site or from where the application is mounted.
        self.assertEqual(answer(asked(kept, "/users", decoded=False, root_path="/admin"))[0], 404)
        for under in ("/staff", "/office/staff"):
            mounted = Wall(site, under=under, allow=nobody)
            self.assertEqual(answer(asked(mounted, "/office/staff/users", root_path="/office"))[0], 404, under)
            self.assertEqual(answer(asked(mounted, "/office/staff/%2e%2e/x", root_path="/office"))[0], 404, under)
            self.assertEqual(answer(asked(mounted, "/office/about", root_path="/office"))[0], 200, under)
        # A percent sign the server has decoded already is not an escape.
        self.assertEqual(answer(asked(kept, "/%2561dmin/users"))[0], 200)

    def test_a_question_without_a_body_and_a_connection_that_is_no_request(self):
        kept = Wall(site, under="/admin", allow=nobody)
        status, headers, body = answer(asked(kept, "/admin/users", method="HEAD"))
        self.assertEqual((status, body, headers["content-length"]), (404, b"", "10"))
        # A websocket in the part is closed before it is accepted, and
        # one outside it is the site's. It is closed whatever the site
        # answers a missing path with: that answer is a page, and the
        # site is not asked to open anything for a caller who is kept out.
        async def page(scope, receive, send):
            await send({"type": "http.response.start", "status": 404, "headers": []})
            await send({"type": "http.response.body", "body": b"nothing here"})

        for missing in (None, "/nothing-here", page):
            closing = Wall(site, under="/admin", allow=nobody, missing=missing)
            self.assertEqual(asked(closing, "/admin/live", kind="websocket"), [{"type": "websocket.close", "code": 1000}])
        self.assertEqual(asked(kept, "/live", kind="websocket"), [{"type": "websocket.accept"}])
        # What is neither is passed on untouched.
        seen = []

        async def lifespan(scope, receive, send):
            seen.append(scope["type"])

        asyncio.run(Wall(lifespan, under="/admin", allow=nobody)({"type": "lifespan"}, None, None))
        self.assertEqual(seen, ["lifespan"])


if __name__ == "__main__":
    unittest.main()
