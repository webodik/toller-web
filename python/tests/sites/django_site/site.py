"""The site's sign-in, its wall and its pages."""

from django.http import HttpResponse, HttpResponseNotFound

from site_paths.django import wall

from .. import who


def signed_in(get_response):
    """Says who the caller is, as a site's sign-in does before its routes."""

    def middleware(request):
        request.who = who.of(request.headers.get("cookie"))
        return get_response(request)

    return middleware


staff_only = wall(under="/admin", allow=lambda request: request.who == "staff")


def page(request):
    return HttpResponse("the shop")


def account(request):
    return HttpResponse("your account") if request.who else HttpResponse("sign in", status=401)


def staff(request, tenant=None):
    status = who.status_for(request.who)
    return HttpResponse("rows" if status == 200 else "no", status=status)


def nothing_here(request, exception):
    """The site's page for a path it does not have. It says of caches what a wall says."""
    return HttpResponseNotFound("nothing here", headers={"cache-control": "private, no-store"})

