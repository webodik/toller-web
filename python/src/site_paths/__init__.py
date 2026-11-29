"""Keeps a part of a site from whoever the site does not let in.

Most sites answer one way for a private route that exists and another
for one that does not, so anybody can list what a site has by asking.
A wall asks the site's own decision before a route is looked up, and
answers every path of the part alike, there or not, for whoever is not
let in.

A wall for each kind of server:

- :mod:`site_paths.asgi` for ASGI: Starlette, FastAPI and others.
- :mod:`site_paths.wsgi` for WSGI: Flask and others.
- :mod:`site_paths.django` for Django, where the decision is given
  Django's own request.

Whether a deployment keeps its part is checked from outside by the one
check there is, ``site-paths-check`` of the package of the same name at
npm, which asks a site written in anything.
"""

from ._paths import plain

__all__ = ["plain"]
__version__ = "0.2.4"
