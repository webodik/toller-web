"""The wall before a WSGI application."""

import json
import unittest
from urllib.parse import unquote_to_bytes

from site_paths.wsgi import Wall

from . import VECTORS



def site(environ, start_response):
    """A small site: it says which path it was asked for."""
    start_response("200 OK", [])
    return [b"site " + environ["PATH_INFO"].encode("latin-1")]


def asked(app, raw, *, method="GET", written=True, **more):
    """Asks an application as a server would: the status, the headers and the body."""
    said = {}

    def start_response(status, headers, exc_info=None):
        said.update(status=int(status.split()[0]), headers=dict(headers))

    # A server gives the path decoded, a byte to a letter, and some give
    # the address as it was written beside.
    environ = {"REQUEST_METHOD": method, "SCRIPT_NAME": "", "PATH_INFO": unquote_to_bytes(raw).decode("latin-1"), "QUERY_STRING": "", **more}
    if written:
        environ.setdefault("RAW_URI", raw + "?page=2")
    body = b"".join(app(environ, start_response))
    return said["status"], said["headers"], body


def nobody(environ):
    return False


class Wsgi(unittest.TestCase):
    def test_whoever_is_not_let_in_is_answered_alike_for_every_path_of_the_part(self):
        listed = json.loads((VECTORS / "wall.json").read_text("utf-8"))
        for part in listed["parts"]:
            kept = Wall(site, under=part["under"], allow=nobody)
            for path in part["kept"]:
                status, headers, body = asked(kept, path)
                self.assertEqual((status, body), (404, b"Not Found\n"), f"{part['under']} keeps {path}")
                self.assertEqual(headers["cache-control"], "private, no-store")
            for path in part["left"]:
                self.assertEqual(asked(kept, path)[0], 200, f"{part['under']} leaves {path}")

    def test_only_true_lets_a_caller_in(self):
        def failing(environ):
            raise RuntimeError("the session store is down")

        # What goes wrong in a decision keeps the caller out, and is
        # written to the site's log.
        with self.assertLogs("site_paths", level="ERROR") as written:
            for allow, let_in in ((lambda environ: True, True), (lambda environ: 1, False), (lambda environ: None, False), (failing, False)):
                kept = Wall(site, under="/admin", allow=allow)
                self.assertEqual(asked(kept, "/admin/users")[0], 200 if let_in else 404)
        self.assertEqual(len(written.output), 1)
        self.assertIn("the session store is down", written.output[0])
        staff = Wall(site, under="/admin", allow=lambda environ: environ.get("HTTP_X_SIGNED_IN_AS") == "staff")
        self.assertEqual(asked(staff, "/admin/users", HTTP_X_SIGNED_IN_AS="staff")[2], b"site /admin/users")
        self.assertEqual(asked(staff, "/admin/users", HTTP_X_SIGNED_IN_AS="customer")[0], 404)
        with self.assertRaises(TypeError):
            Wall(site, under="/admin", allow=None)

    def test_a_caller_who_is_kept_out_is_answered_by_the_sites_own_application_and_the_site_is_not_asked(self):
        reached = []

        def counting(environ, start_response):
            reached.append(environ["PATH_INFO"])
            return site(environ, start_response)

        def own(environ, start_response):
            start_response("404 Not Found", [("x-made-by", "the owner")])
            return [b"nothing here"]

        kept = Wall(counting, under="/admin", allow=nobody, missing=own)
        there, not_there = asked(kept, "/admin/users"), asked(kept, "/admin/qzvkp")
        self.assertEqual(there, (404, {"x-made-by": "the owner", "cache-control": "private, no-store"}, b"nothing here"))
        self.assertEqual(there, not_there)
        self.assertEqual(reached, [])
        # What answers is an application, and no path of the site's:
        # nothing that is kept out is passed on to the site.
        with self.assertRaises(TypeError):
            Wall(site, under="/admin", allow=nobody, missing="/nothing-here")

    def test_what_a_caller_who_is_kept_out_gets_is_a_404_that_no_cache_may_keep_however_it_is_made(self):
        def says_otherwise(environ, start_response):
            start_response("404 Not Found", [("Cache-Control", "public, max-age=60")])
            return [b"nothing here"]

        def begun_as_it_is_read(environ, start_response):
            # An application may start its answer only as the first of it is asked for.
            start_response("404 Not Found", [("Cache-Control", "public, max-age=60")])
            yield b"nothing "
            yield b"here"

        def nothing_at_all(environ, start_response):
            return []

        def failing(environ, start_response):
            raise RuntimeError("the page could not be made")

        def failing_as_it_is_read(environ, start_response):
            raise RuntimeError("the page could not be made")
            yield b""

        # What is no answer, and what fails, is written to the site's log.
        with self.assertLogs("site_paths", level="ERROR") as written:
            for missing in (None, says_otherwise, begun_as_it_is_read, nothing_at_all, failing, failing_as_it_is_read):
                with self.subTest(missing):
                    status, headers, body = asked(Wall(site, under="/admin", allow=nobody, missing=missing), "/admin/users")
                    self.assertEqual((status, headers["cache-control"], bool(body)), (404, "private, no-store", True))
        self.assertEqual(len(written.output), 3)
        # An answer that is closed when it has been read is closed still.
        closed = []

        class Closing(list):
            def close(self):
                closed.append(True)

        def closing(environ, start_response):
            start_response("404 Not Found", [])
            return Closing([b"nothing here"])

        answer = Wall(site, under="/admin", allow=nobody, missing=closing)({"REQUEST_METHOD": "GET", "PATH_INFO": "/admin/users"}, lambda *said: None)
        self.assertEqual(b"".join(answer), b"nothing here")
        answer.close()
        self.assertEqual(closed, [True])

    def test_where_the_decision_could_not_be_had_a_wall_with_a_pattern_gives_its_owners_own_answer_for_that(self):
        def try_again(environ, start_response):
            start_response("503 Service Unavailable", [("Cache-Control", "public, max-age=60"), ("Retry-After", "5")])
            return [b"try again in a moment"]

        def down(environ):
            raise RuntimeError("the store is down")

        single = r"^/orders/[^/]+$"
        with self.assertLogs("site_paths", level="ERROR") as written:
            kept = Wall(site, match=single, allow=down, undecided=try_again)
            self.assertEqual(asked(kept, "/orders/17"), (503, {"Retry-After": "5", "cache-control": "private, no-store"}, b"try again in a moment"))
        self.assertIn("the store is down", written.output[0])
        # A decision that was made, and was no: as for an order that is
        # not there.
        self.assertEqual(asked(Wall(site, match=single, allow=nobody, undecided=try_again), "/orders/17")[0], 404)
        # Where that answer fails or starts nothing, the caller is kept out.
        def no_page(environ, start_response):
            raise RuntimeError("no page for it")

        def nothing_at_all(environ, start_response):
            return []

        with self.assertLogs("site_paths", level="ERROR") as written:
            for broken in (no_page, nothing_at_all):
                with self.subTest(broken):
                    status, headers, _ = asked(Wall(site, match=single, allow=down, undecided=broken), "/orders/17")
                    self.assertEqual((status, headers["cache-control"]), (404, "private, no-store"))
        self.assertEqual(len(written.output), 4)
        # It is for a wall with a pattern, and is an application.
        with self.assertRaises(TypeError):
            Wall(site, under="/admin", allow=nobody, undecided=try_again)
        with self.assertRaises(TypeError):
            Wall(site, match=single, allow=nobody, undecided="/try-again")

    def test_a_path_is_read_as_written_and_as_the_server_passes_it_on(self):
        kept = Wall(site, under="/admin", allow=nobody)
        # A server that says nothing of how the path was written.
        self.assertEqual(asked(kept, "/admin/../users", written=False)[0], 404)
        # An application mounted below another is given the rest of the
        # path. A part is kept whether it is named from the top of the
        # site or from where the application is mounted.
        self.assertEqual(asked(kept, "/users", written=False, SCRIPT_NAME="/admin")[0], 404)
        for under in ("/staff", "/office/staff"):
            mounted = Wall(site, under=under, allow=nobody)
            self.assertEqual(asked(mounted, "/staff/users", SCRIPT_NAME="/office", RAW_URI="/office/staff/users")[0], 404, under)
            self.assertEqual(asked(mounted, "/about", SCRIPT_NAME="/office", RAW_URI="/office/about")[0], 200, under)
        # A percent sign the server has decoded already is not an escape.
        self.assertEqual(asked(kept, "/%2561dmin/users")[0], 200)
        # A proxy may be asked with the whole address.
        self.assertEqual(asked(kept, "/about", RAW_URI="http://shop.example/admin/users?x=1")[0], 404)

    def test_a_question_without_a_body_is_answered_without_one(self):
        status, headers, body = asked(Wall(site, under="/admin", allow=nobody), "/admin/users", method="HEAD")
        self.assertEqual((status, body, headers["content-length"]), (404, b"", "10"))


if __name__ == "__main__":
    unittest.main()
