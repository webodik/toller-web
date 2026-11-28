"""A small site on FastAPI: a page, an account, and routes for the staff.

One of the staff's routes has a parameter in it, which a path with dots
in the parameter's place would find past a wall that read the path
otherwise than the router does. `WALL=off` runs it with no wall.
"""

import os

from fastapi import FastAPI, Request
from fastapi.responses import PlainTextResponse

from site_paths.asgi import Wall

from . import who

app = FastAPI()


def caller(request: Request):
    return who.of(request.headers.get("cookie"))


@app.get("/")
def page():
    return PlainTextResponse("the shop")


@app.get("/account")
def account(request: Request):
    return PlainTextResponse("your account") if caller(request) else PlainTextResponse("sign in", 401)


@app.get("/admin/users")
@app.get("/admin/export.csv")
@app.get("/admin/{tenant}/users")
def staff(request: Request):
    status = who.status_for(caller(request))
    return PlainTextResponse("rows" if status == 200 else "no", status)


if os.environ.get("WALL") != "off":
    app.add_middleware(
        Wall,
        under="/admin",
        allow=lambda scope: who.of(dict(scope["headers"]).get(b"cookie", b"").decode()) == "staff",
        missing="/nothing-here",
    )
