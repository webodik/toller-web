"""A small site on FastAPI: a page, an account, and routes for the staff.

One of the staff's routes has a parameter in it, which a path with dots
in the parameter's place would find past a wall that read the path
otherwise than the router does. An application of the staff's own is
mounted below it, with a wall that names its part from where it is
mounted. `WALL=off` runs it with no wall.

FastAPI lists every route in `/openapi.json` to whoever asks. The
staff's routes are left out of it: a wall keeps what is asked for, and
not what the site publishes of itself.
"""

import os

from fastapi import APIRouter, FastAPI, Request
from fastapi.responses import JSONResponse, PlainTextResponse

from site_paths.asgi import Wall

from . import who

app = FastAPI()
staff_only = APIRouter(include_in_schema=False)
office = FastAPI(openapi_url=None)


def caller(request: Request):
    return who.of(request.headers.get("cookie"))


def is_staff(scope):
    return who.of(dict(scope["headers"]).get(b"cookie", b"").decode()) == "staff"


@app.get("/")
def page():
    return PlainTextResponse("the shop")


@app.get("/account")
def account(request: Request):
    return PlainTextResponse("your account") if caller(request) else PlainTextResponse("sign in", 401)


@staff_only.get("/admin/users")
@staff_only.get("/admin/export.csv")
@staff_only.get("/admin/{tenant}/users")
@office.get("/staff/users")
def staff(request: Request):
    status = who.status_for(caller(request))
    return PlainTextResponse("rows" if status == 200 else "no", status)


app.include_router(staff_only)
app.mount("/office", office)

if os.environ.get("WALL") != "off":
    # What FastAPI itself answers for a path it does not have.
    nothing_here = JSONResponse({"detail": "Not Found"}, status_code=404)
    app.add_middleware(Wall, under="/admin", allow=is_staff, missing=nothing_here)
    office.add_middleware(Wall, under="/staff", allow=is_staff, missing=nothing_here)
