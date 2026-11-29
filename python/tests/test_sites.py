"""Each small site behind a real server, asked by hand and by the one check there is.

The check is the command of the package `site-paths` at npm, which asks
a site written in anything. It is run only where `SITE_PATHS_CHECK`
names it, with its version, so that the tests fetch and run nothing by
themselves:

    SITE_PATHS_CHECK="npx --yes --package site-paths@0.1.12 site-paths-check" python -m unittest discover -s tests -t .

Where it is not named, the tests that need it are skipped, except
where the tests run for everybody (`CI` is set): there it has to be
named.
"""

import http.client
import os
import pathlib
import shlex
import socket
import subprocess
import sys
import time
import unittest

from .sites import who

HERE = pathlib.Path(__file__).parent.parent
CHECK = shlex.split(os.environ.get("SITE_PATHS_CHECK", ""))
UVICORN = [sys.executable, "-m", "uvicorn", "--log-level", "warning", "--port"]
GUNICORN = [sys.executable, "-m", "gunicorn", "--log-level", "warning", "--bind"]
SERVERS = {
    "FastAPI on uvicorn": lambda port: [*UVICORN, port, "tests.sites.fastapi_site:app"],
    "Flask on gunicorn": lambda port: [*GUNICORN, f"127.0.0.1:{port}", "tests.sites.flask_site:app"],
    "Django on gunicorn": lambda port: [*GUNICORN, f"127.0.0.1:{port}", "tests.sites.django_site.wsgi:application"],
    "Django on uvicorn": lambda port: [*UVICORN, port, "tests.sites.django_site.asgi:application"],
}
# Dots where a route has a parameter, written as a browser would not.
DOTS = ["/admin/..", "/admin/%2e%2e", "/admin/%2e%2e/users", "/admin/.%2E/users", "/admin/..;/users", "/x/../admin/%2e%2e/users"]
# The staff's routes asked with the whole address, as a proxy is asked:
# a server may find the route by the path in it all the same.
WHOLE = ["http://shop.internal/admin/users", "http://shop.internal/admin/%2e%2e/users"]
# Other ways to write the address of one customer's order, and what
# lies below it. Whoever may not read the order is answered with it at
# none of them.
SPELLED = ["/Orders/17", "/orders//17", "/orders/17/", "/orders/17/items", "/orders/17;v=1", "/orders/18/../17", "/orders/18%2F..%2F17", "/orders/017"]


class Site:
    """One of the small sites behind its server, for as long as a test asks it."""

    def __init__(self, command, wall):
        with socket.socket() as free:
            free.bind(("127.0.0.1", 0))
            self.port = free.getsockname()[1]
        environment = {**os.environ, "WALL": wall, "PYTHONPATH": f"{HERE / 'src'}{os.pathsep}{HERE}"}
        self.server = subprocess.Popen(command(str(self.port)), cwd=HERE, env=environment, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)

    def __enter__(self):
        for _ in range(100):
            try:
                socket.create_connection(("127.0.0.1", self.port), timeout=0.2).close()
                return self
            except OSError:
                if self.server.poll() is not None:
                    raise RuntimeError(self.server.stderr.read().decode()) from None
                time.sleep(0.1)
        raise RuntimeError("the site did not come up")

    def __exit__(self, *_):
        self.server.terminate()
        self.server.wait(10)
        self.server.stderr.close()

    def asked(self, path, cookie=None):
        """Asks for a path as it is written here: the status, the body, and what is said of caches and of where to go."""
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        connection.request("GET", path, headers={"cookie": cookie} if cookie else {})
        answer = connection.getresponse()
        found = answer.status, answer.read(), answer.getheader("cache-control"), answer.getheader("location")
        connection.close()
        return found

    def checked(self):
        """Runs the check as a stranger, a customer and the staff: how it ended and what it said."""
        told = ["--url", f"http://127.0.0.1:{self.port}", "--under", "/admin", "--customer-can", "/account", "--rounds", "8", "--timing", "warn"]
        for route in who.ROUTES:
            told += ["--has", route]
        environment = {**os.environ, "WALL_STAFF": f"cookie: {who.STAFF}", "WALL_CUSTOMER": f"cookie: {who.CUSTOMER}"}
        ended = subprocess.run([*CHECK, *told], env=environment, capture_output=True, text=True, timeout=300)
        return ended.returncode, ended.stdout + ended.stderr

    def checked_at_an_order(self, number, owner, other):
        """Runs the check at one customer's order, held against numbers no order has: its owner as the caller who is let in, the other customer as the one who is not."""
        told = ["--url", f"http://127.0.0.1:{self.port}", "--under", "/orders", "--customer-can", "/account", "--rounds", "8", "--timing", "warn"]
        told += ["--has", f"/orders/{number}", "--shows", who.ORDERS[number][1]]
        for name in who.NO_ORDERS:
            told += ["--has-not", name]
        environment = {**os.environ, "WALL_STAFF": f"cookie: {owner}", "WALL_CUSTOMER": f"cookie: {other}"}
        ended = subprocess.run([*CHECK, *told], env=environment, capture_output=True, text=True, timeout=300)
        return ended.returncode, ended.stdout + ended.stderr


class Sites(unittest.TestCase):
    def check_is_named(self):
        if not CHECK:
            if os.environ.get("CI"):
                self.fail("SITE_PATHS_CHECK names no command of the check")
            self.skipTest("SITE_PATHS_CHECK names no command of the check")

    def test_behind_the_wall_the_check_finds_nothing_that_tells_on_any_of_the_sites(self):
        self.check_is_named()
        for name, command in SERVERS.items():
            with self.subTest(name), Site(command, "on") as site:
                code, said = site.checked()
                self.assertEqual(code, 0, f"{name}\n{said}")

    def test_behind_the_wall_whoever_is_kept_out_is_answered_alike_on_every_site(self):
        for name, command in SERVERS.items():
            with self.subTest(name), Site(command, "on") as site:
                # A route that is there, a name that is not, and dots where
                # a route has a parameter are all answered alike.
                # And no cache between may keep what a caller who is kept out got.
                missing = site.asked("/admin/qzvkp")
                self.assertEqual((missing[0], missing[2], missing[3]), (404, "private, no-store", None), name)
                for path in ["/admin/users", "/admin/x/users", *DOTS]:
                    self.assertEqual(site.asked(path), missing, f"{name}: {path}")
                # Asked with the whole address, a route is answered as a
                # name that is not there is when it is asked so. Some
                # servers find the route by the path in it, where the
                # wall answers, and some find no route at all.
                missing_so = site.asked("http://shop.internal/admin/qzvkp")
                self.assertEqual(missing_so[0], 404, name)
                for path in WHOLE:
                    self.assertEqual(site.asked(path), missing_so, f"{name}: {path}")
                self.assertEqual(site.asked("/admin/users", who.CUSTOMER), missing, name)
                # It is the page the site itself answers with for a path
                # it does not have.
                self.assertEqual(site.asked("/qzvkp")[:2], missing[:2], name)
                # The staff go on to the routes, and the rest of the site is as it was.
                self.assertEqual(site.asked("/admin/users", who.STAFF)[:2], (200, b"rows"), name)
                self.assertEqual(site.asked("/admin/x/users", who.STAFF)[:2], (200, b"rows"), name)
                self.assertEqual(site.asked("/")[0], 200, name)
                if name.startswith("Django"):
                    # The site's page for a missing path says of caches
                    # what the wall says, so nothing in the answer
                    # tells that a part is kept.
                    self.assertEqual(site.asked("/qzvkp"), missing, name)
                    # A route that ends with a slash, asked for without
                    # one, is not sent on to it: Django's middleware that
                    # would do so comes after the wall. A page outside
                    # the part is sent on as ever.
                    self.assertEqual(site.asked("/admin/reports"), missing, name)
                    self.assertEqual(site.asked("/admin/reports/", who.STAFF)[:2], (200, b"rows"), name)
                    self.assertEqual(site.asked("/about")[::3], (301, "/about/"), name)
                if name.startswith("FastAPI"):
                    # What the site publishes of itself names no route of
                    # the staff's.
                    status, published = site.asked("/openapi.json")[:2]
                    self.assertEqual(status, 200, name)
                    self.assertIn(b"/account", published)
                    for kept in (b"/admin", b"/staff", b"tenant"):
                        self.assertNotIn(kept, published, name)
                    # An application mounted below the site keeps its
                    # part, named from where it is mounted.
                    there = site.asked("/office/staff/users")
                    self.assertEqual((there[0], there[2]), (404, "private, no-store"), name)
                    self.assertEqual(there, site.asked("/office/staff/qzvkp"), name)
                    self.assertEqual(site.asked("/office/staff/users", who.STAFF)[:2], (200, b"rows"), name)

    def test_behind_a_wall_for_single_orders_the_check_finds_nothing_that_tells_whichever_customer_asks(self):
        self.check_is_named()
        for name, command in SERVERS.items():
            with self.subTest(name), Site(command, "on") as site:
                for number, owner, other in [("17", who.CUSTOMER, who.OTHER), ("18", who.OTHER, who.CUSTOMER)]:
                    code, said = site.checked_at_an_order(number, owner, other)
                    self.assertEqual(code, 0, f"{name}, order {number}\n{said}")
                    self.assertIn(f"what the staff are answered at /orders/{number} shows what it was said to", said)
                    # What an order says is written nowhere.
                    self.assertNotIn(who.ORDERS[number][1], said)

    def test_behind_a_wall_for_single_orders_only_its_owner_and_the_staff_are_answered_at_one_on_every_site(self):
        for name, command in SERVERS.items():
            with self.subTest(name), Site(command, "on") as site:
                # Another customer and a stranger are answered at an order
                # as at a number no order has, and no cache may keep it.
                for caller in (who.OTHER, None):
                    missing = site.asked(who.NO_ORDERS[0], caller)
                    self.assertEqual((missing[0], missing[2], missing[3]), (404, "private, no-store", None), name)
                    self.assertEqual(site.asked("/orders/17", caller), missing, name)
                # Each owner is answered with their own order, and so are the staff.
                self.assertEqual(site.asked("/orders/17", who.CUSTOMER)[:2], (200, b"order A-1042"), name)
                self.assertEqual(site.asked("/orders/18", who.OTHER)[:2], (200, b"order B-2001"), name)
                self.assertEqual(site.asked("/orders/17", who.STAFF)[:2], (200, b"order A-1042"), name)
                # The owner at a number no order has is answered as anybody is there.
                self.assertEqual(site.asked(who.NO_ORDERS[0], who.CUSTOMER), site.asked(who.NO_ORDERS[0], who.OTHER), name)
                # However an order's address is written, whoever may
                # not read the order is told that nothing is there. Its
                # owner and the staff are answered with that order or
                # told the same: never with another order.
                for path in SPELLED:
                    for caller in (who.OTHER, None):
                        status, body = site.asked(path, caller)[:2]
                        self.assertEqual(status, 404, f"{name}: {path}")
                        self.assertNotIn(b"order ", body, f"{name}: {path}")
                    for caller in (who.CUSTOMER, who.STAFF):
                        status, body = site.asked(path, caller)[:2]
                        self.assertIn((status, body), [(200, b"order A-1042"), (404, body)], f"{name}: {path}")
                        self.assertNotIn(b"B-2001", body, f"{name}: {path}")
                # The list of one's own orders is the site's, and not the wall's.
                self.assertEqual(site.asked("/orders", who.CUSTOMER)[:2], (200, b"your orders"), name)
                self.assertEqual(site.asked("/orders")[:2], (401, b"sign in"), name)

    def test_with_no_wall_the_check_fails_at_an_order_on_every_site(self):
        self.check_is_named()
        for name, command in SERVERS.items():
            with self.subTest(name), Site(command, "off") as site:
                code, said = site.checked_at_an_order("17", who.CUSTOMER, who.OTHER)
                self.assertEqual(code, 1, f"{name}\n{said}")
                self.assertIn("a customer is answered 200 at /orders/17: it is served to whoever asks", said)

    def test_with_no_wall_the_check_fails_on_every_site(self):
        self.check_is_named()
        for name, command in SERVERS.items():
            with self.subTest(name), Site(command, "off") as site:
                code, said = site.checked()
                self.assertEqual(code, 1, f"{name}\n{said}")
                self.assertIn("FAIL", said)


if __name__ == "__main__":
    unittest.main()
