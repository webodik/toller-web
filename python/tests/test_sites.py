"""Each small site behind a real server, asked by the one check there is and by hand.

The check is the command of the package `site-paths` at npm, which asks
a site written in anything. `SITE_PATHS_CHECK` names another way to run
it, such as a checkout of it.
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
CHECK = shlex.split(os.environ.get("SITE_PATHS_CHECK", "npx --yes --package site-paths site-paths-check"))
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
        """Asks for a path as it is written here: the status and the body."""
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        connection.request("GET", path, headers={"cookie": cookie} if cookie else {})
        answer = connection.getresponse()
        found = answer.status, answer.read()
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


class Sites(unittest.TestCase):
    def test_behind_the_wall_the_check_finds_nothing_that_tells_on_any_of_the_sites(self):
        for name, command in SERVERS.items():
            with self.subTest(name), Site(command, "on") as site:
                code, said = site.checked()
                self.assertEqual(code, 0, f"{name}\n{said}")
                # A route that is there, a name that is not, and dots where
                # a route has a parameter are all answered alike.
                missing = site.asked("/admin/qzvkp")
                self.assertEqual(missing[0], 404, name)
                for path in ["/admin/users", "/admin/x/users", *DOTS]:
                    self.assertEqual(site.asked(path), missing, f"{name}: {path}")
                self.assertEqual(site.asked("/admin/users", who.CUSTOMER), missing, name)
                # The staff go on to the routes, and the rest of the site is as it was.
                self.assertEqual(site.asked("/admin/users", who.STAFF), (200, b"rows"), name)
                self.assertEqual(site.asked("/admin/x/users", who.STAFF), (200, b"rows"), name)
                self.assertEqual(site.asked("/")[0], 200, name)

    def test_with_no_wall_the_check_fails_on_every_site(self):
        for name, command in SERVERS.items():
            with self.subTest(name), Site(command, "off") as site:
                code, said = site.checked()
                self.assertEqual(code, 1, f"{name}\n{said}")
                self.assertIn("FAIL", said)


if __name__ == "__main__":
    unittest.main()
