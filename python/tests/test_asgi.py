"""The wall before an ASGI application."""

import asyncio
import json
import unittest
from urllib.parse import unquote_to_bytes

from site_paths.asgi import Wall

from . import VECTORS



async def site(scope, receive, send):
    """A small site: it says which path it was asked for."""
    if scope["type"] == "websocket":
        return await send({"type": "websocket.accept"})
    await send({"type": "http.response.start", "status": 200, "headers": []})
    await send({"type": "http.response.body", "body": b"site " + scope["path"].encode()})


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

        # What goes wrong in a decision keeps the caller out, and is
        # written to the site's log: a failure, and a decision that did
        # not come in time.
        with self.assertLogs("site_paths", level="ERROR") as written:
            for allow, let_in in ((lambda scope: True, True), (in_time, True), (lambda scope: 1, False), (lambda scope: None, False), (failing, False), (late, False)):
                kept = Wall(site, under="/admin", allow=allow, patience=0.05)
                self.assertEqual(answer(asked(kept, "/admin/users"))[0], 200 if let_in else 404)
        self.assertEqual(len(written.output), 2)
        self.assertIn("the session store is down", written.output[0])
        self.assertIn("TimeoutError", written.output[1])
        with self.assertRaises(TypeError):
            Wall(site, under="/admin", allow=None)

    def test_the_decision_is_given_what_the_connection_carries(self):
        staff = lambda scope: dict(scope["headers"]).get(b"x-signed-in-as") == b"staff"
        kept = Wall(site, under="/admin", allow=staff)
        self.assertEqual(answer(asked(kept, "/admin/users", headers=[(b"x-signed-in-as", b"staff")]))[2], b"site /admin/users")
        self.assertEqual(answer(asked(kept, "/admin/users", headers=[(b"x-signed-in-as", b"customer")]))[0], 404)

    def test_a_caller_who_is_kept_out_is_answered_by_the_sites_own_application_and_the_site_is_not_asked(self):
        reached = []

        async def counting(scope, receive, send):
            reached.append(scope["path"])
            await site(scope, receive, send)

        async def own(scope, receive, send):
            await send({"type": "http.response.start", "status": 404, "headers": [(b"x-made-by", b"the owner")]})
            await send({"type": "http.response.body", "body": b"nothing here"})

        kept = Wall(counting, under="/admin", allow=nobody, missing=own)
        there, not_there = answer(asked(kept, "/admin/users")), answer(asked(kept, "/admin/qzvkp"))
        self.assertEqual(there, (404, {"x-made-by": "the owner", "cache-control": "private, no-store"}, b"nothing here"))
        self.assertEqual(there, not_there)
        self.assertEqual(reached, [])
        # What answers is an application, and no path of the site's:
        # nothing that is kept out is passed on to the site.
        with self.assertRaises(TypeError):
            Wall(site, under="/admin", allow=nobody, missing="/nothing-here")

    def test_what_a_caller_who_is_kept_out_gets_is_a_404_that_no_cache_may_keep_however_it_is_made(self):
        # Whatever an answer says of a cache, no cache between may keep
        # what a caller who was kept out got: it would be given to
        # whoever asks next, the staff among them.
        async def says_otherwise(scope, receive, send):
            await send({"type": "http.response.start", "status": 404, "headers": [(b"Cache-Control", b"public, max-age=60")]})
            await send({"type": "http.response.body", "body": b"nothing here"})

        async def nothing_at_all(scope, receive, send):
            return None

        async def failing(scope, receive, send):
            raise RuntimeError("the page could not be made")

        # What is no answer, and what fails, is written to the site's log.
        with self.assertLogs("site_paths", level="ERROR") as written:
            for missing in (None, says_otherwise, nothing_at_all, failing):
                with self.subTest(missing):
                    status, headers, body = answer(asked(Wall(site, under="/admin", allow=nobody, missing=missing), "/admin/users"))
                    self.assertEqual((status, headers["cache-control"], bool(body)), (404, "private, no-store", True))
        self.assertEqual(len(written.output), 2)
        self.assertIn("the page could not be made", written.output[1])

    def test_where_the_decision_could_not_be_had_a_wall_with_a_pattern_gives_its_owners_own_answer_for_that(self):
        async def try_again(scope, receive, send):
            await send({"type": "http.response.start", "status": 503, "headers": [(b"Cache-Control", b"public, max-age=60"), (b"retry-after", b"5")]})
            await send({"type": "http.response.body", "body": b"try again in a moment"})

        def down(scope):
            raise RuntimeError("the store is down")

        async def down_later(scope):
            raise RuntimeError("the store is down")

        async def never(scope):
            await asyncio.sleep(3600)

        single = r"^/orders/[^/]+$"
        # A decision that failed, at once or when awaited, and one that
        # did not come.
        with self.assertLogs("site_paths", level="ERROR") as written:
            for failing in (down, down_later, never):
                with self.subTest(failing):
                    kept = Wall(site, match=single, allow=failing, undecided=try_again, patience=0.05)
                    self.assertEqual(answer(asked(kept, "/orders/17")), (503, {"retry-after": "5", "cache-control": "private, no-store"}, b"try again in a moment"))
        self.assertEqual(len(written.output), 3)
        # One that was made, and was no: as for an order that is not there.
        self.assertEqual(answer(asked(Wall(site, match=single, allow=nobody, undecided=try_again), "/orders/17"))[0], 404)
        # Where that answer fails or sends nothing, the caller is kept out.
        async def no_page(scope, receive, send):
            raise RuntimeError("no page for it")

        async def nothing_at_all(scope, receive, send):
            return None

        with self.assertLogs("site_paths", level="ERROR") as written:
            for broken in (no_page, nothing_at_all):
                with self.subTest(broken):
                    status, headers, _ = answer(asked(Wall(site, match=single, allow=down, undecided=broken), "/orders/17"))
                    self.assertEqual((status, headers["cache-control"]), (404, "private, no-store"))
        self.assertEqual(len(written.output), 4)
        # A websocket is closed all the same: the answer is a page.
        with self.assertLogs("site_paths", level="ERROR"):
            self.assertEqual(asked(Wall(site, match=single, allow=down, undecided=try_again), "/orders/17", kind="websocket"), [{"type": "websocket.close", "code": 1000}])
        # It is for a wall with a pattern: under a part it would say
        # that the part is kept. And it is an application.
        with self.assertRaises(TypeError):
            Wall(site, under="/admin", allow=nobody, undecided=try_again)
        with self.assertRaises(TypeError):
            Wall(site, match=single, allow=nobody, undecided="/try-again")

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

        for missing in (None, page):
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
