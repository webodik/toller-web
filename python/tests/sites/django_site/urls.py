from django.urls import path

from . import site

urlpatterns = [
    path("", site.page),
    path("account", site.account),
    path("admin/users", site.staff),
    path("admin/export.csv", site.staff),
    path("admin/<str:tenant>/users", site.staff),
]
