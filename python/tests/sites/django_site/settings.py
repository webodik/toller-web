"""A small site on Django: a page, an account, and routes for the staff.

`WALL=off` runs it with no wall.
"""

import os

SECRET_KEY = "of no use to anybody: the site keeps no session"
DEBUG = False
ALLOWED_HOSTS = ["*"]
ROOT_URLCONF = "tests.sites.django_site.urls"
USE_TZ = True
MIDDLEWARE = ["tests.sites.django_site.site.signed_in"]
if os.environ.get("WALL") != "off":
    MIDDLEWARE.append("tests.sites.django_site.site.staff_only")
