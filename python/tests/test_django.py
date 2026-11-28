"""The wall as Django's middleware, given Django's own request."""

import asyncio
import unittest

import django
from django.conf import settings

if not settings.configured:
    settings.configure(ALLOWED_HOSTS=["*"], ROOT_URLCONF=__name__, MIDDLEWARE=[])
    django.setup()

from django.http import Http404, HttpResponse  # noqa: E402
from django.test import AsyncRequestFactory, RequestFactory  # noqa: E402

from site_paths.django import wall  # noqa: E402

urlpatterns = []


def site(request):
    return HttpResponse("the site")


async def site_awaited(request):
    return HttpResponse("the site")


def failing(request):
    raise RuntimeError("the session store is down")


class Django(unittest.TestCase):
    def test_only_true_lets_a_caller_in_and_the_rest_of_the_site_is_untouched(self):
        ask = RequestFactory()
        for allow, let_in in ((lambda request: True, True), (lambda request: 1, False), (lambda request: None, False), (failing, False)):
            kept = wall(under="/admin", allow=allow)(site)
            if let_in:
                self.assertEqual(kept(ask.get("/admin/users")).content, b"the site")
            else:
                # Django makes the site's own page for a missing path of this.
                with self.assertRaises(Http404):
                    kept(ask.get("/admin/users"))
            self.assertEqual(kept(ask.get("/about")).content, b"the site")
        with self.assertRaises(TypeError):
            wall(under="/admin", allow=None)

    def test_the_decision_is_given_what_the_sites_sign_in_left_on_the_request(self):
        kept = wall(under="/admin", allow=lambda request: request.who == "staff")(site)
        asked = RequestFactory().get("/admin/users")
        asked.who = "staff"
        self.assertEqual(kept(asked).content, b"the site")
        asked.who = "customer"
        with self.assertRaises(Http404):
            kept(asked)

    def test_an_answer_of_the_sites_own_is_given_where_there_is_one(self):
        ask = RequestFactory()
        own = wall(under="/admin", allow=lambda request: False, missing=lambda request: HttpResponse("nothing here", status=404))(site)
        self.assertEqual(own(ask.get("/admin/users")).content, b"nothing here")
        with self.assertRaises(Http404):
            wall(under="/admin", allow=lambda request: False, missing=failing)(site)(ask.get("/admin/users"))

    def test_dots_where_a_route_has_a_parameter_do_not_lead_past_the_wall(self):
        kept = wall(under="/admin", allow=lambda request: False)(site)
        ask = RequestFactory()
        for path in ("/admin/../users", "/admin/%2e%2e/users", "/admin/..;/users"):
            with self.assertRaises(Http404, msg=path):
                kept(ask.get(path))

    def test_where_django_runs_on_asgi_the_decision_is_awaited_or_made_in_a_thread(self):
        async def in_time(request):
            return True

        async def late(request):
            await asyncio.sleep(1)
            return True

        ask = AsyncRequestFactory()
        for allow, let_in in ((in_time, True), (lambda request: True, True), (lambda request: False, False), (failing, False), (late, False)):
            kept = wall(under="/admin", allow=allow, patience=0.05)(site_awaited)
            if let_in:
                self.assertEqual(asyncio.run(kept(ask.get("/admin/users"))).content, b"the site")
            else:
                with self.assertRaises(Http404):
                    asyncio.run(kept(ask.get("/admin/users")))


if __name__ == "__main__":
    unittest.main()
