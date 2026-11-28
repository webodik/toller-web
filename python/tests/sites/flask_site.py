"""A small site on Flask: a page, an account, and routes for the staff.

`WALL=off` runs it with no wall.
"""

import os

from flask import Flask, request
from werkzeug.exceptions import NotFound

from site_paths.wsgi import Wall

from . import who

app = Flask(__name__)


def caller():
    return who.of(request.headers.get("cookie"))


@app.get("/")
def page():
    return "the shop"


@app.get("/account")
def account():
    return ("your account", 200) if caller() else ("sign in", 401)


@app.get("/admin/users")
@app.get("/admin/export.csv")
@app.get("/admin/<tenant>/users")
def staff(tenant=None):
    status = who.status_for(caller())
    return ("rows" if status == 200 else "no", status)


if os.environ.get("WALL") != "off":
    app.wsgi_app = Wall(
        app.wsgi_app,
        under="/admin",
        allow=lambda environ: who.of(environ.get("HTTP_COOKIE")) == "staff",
        # What Flask itself answers for a path it does not have.
        missing=NotFound(),
    )
