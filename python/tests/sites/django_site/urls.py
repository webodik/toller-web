from django.urls import path

from . import site

urlpatterns = [
    path("", site.page),
    path("account", site.account),
    path("admin/users", site.staff),
    path("admin/export.csv", site.staff),
    # Routes that end with a slash, as most of a Django site's do.
    path("admin/reports/", site.staff),
    path("about/", site.page),
    path("admin/<str:tenant>/users", site.staff),
    path("orders", site.orders),
    path("orders/<str:number>", site.order),
]

# The site's own page for a path it does not have, which a wall answers
# with as well.
handler404 = site.nothing_here

