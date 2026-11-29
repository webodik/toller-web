"""The site's sign-in, its wall and its pages."""

from django.http import Http404, HttpResponse, HttpResponseNotFound

from site_paths.django import wall

from .. import who


def signed_in(get_response):
    """Says who the caller is, as a site's sign-in does before its routes."""

    def middleware(request):
        request.who = who.of(request.headers.get("cookie"))
        return get_response(request)

    return middleware


staff_only = wall(under="/admin", allow=lambda request: request.who == "staff")
# Single orders, by the site's rule for whose an order is.
single_orders = wall(match=who.SINGLE_ORDERS, allow=lambda request: who.may_read(request.who, request.path))


def page(request):
    return HttpResponse("the shop")


def account(request):
    return HttpResponse("your account") if request.who else HttpResponse("sign in", status=401)


def staff(request, tenant=None):
    status = who.status_for(request.who)
    return HttpResponse("rows" if status == 200 else "no", status=status)


def orders(request):
    return HttpResponse("your orders") if request.who else HttpResponse("sign in", status=401)


def order(request, number):
    found = who.order_for(request.who, number)
    if found is None:
        raise Http404()
    return HttpResponse(found[1], status=found[0])


def nothing_here(request, exception):
    """The site's page for a path it does not have. It says of caches what a wall says."""
    return HttpResponseNotFound("nothing here", headers={"cache-control": "private, no-store"})

