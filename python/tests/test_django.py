"""The wall as Django's middleware, given Django's own request."""

import asyncio
import unittest

import django
from django.conf import settings

if not settings.configured:
    settings.configure(ALLOWED_HOSTS=["*"], ROOT_URLCONF=__name__, MIDDLEWARE=[], SECRET_KEY="of no use to anybody")
    django.setup()

from django.core.exceptions import ImproperlyConfigured  # noqa: E402
from django.core.handlers.base import BaseHandler  # noqa: E402
from django.http import HttpResponse  # noqa: E402
from django.test import AsyncRequestFactory, RequestFactory, override_settings  # noqa: E402
from django.urls import path  # noqa: E402

from site_paths.django import wall  # noqa: E402


def site(request):
    return HttpResponse("the site")


async def site_awaited(request):
    return HttpResponse("the site")


def failing(request):
    raise RuntimeError("the session store is down")


urlpatterns = [path("admin/reports/", site), path("about/", site)]
staff = wall(under="/admin", allow=lambda request: False)
COMMON = "django.middleware.common.CommonMiddleware"
LOCALE = "django.middleware.locale.LocaleMiddleware"
WALL = f"{__name__}.staff"


class Django(unittest.TestCase):
    def kept_out(self, response):
        """The site's own page for a missing path, which no cache may keep."""
        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.headers["Cache-Control"], "private, no-store")
        self.assertIn(b"Not Found", response.content)

    def test_only_true_lets_a_caller_in_and_the_rest_of_the_site_is_untouched(self):
        ask = RequestFactory()
        # What goes wrong in a decision keeps the caller out, and is
        # written to the site's log.
        with self.assertLogs("site_paths", level="ERROR") as written:
            for allow, let_in in ((lambda request: True, True), (lambda request: 1, False), (lambda request: None, False), (failing, False)):
                kept = wall(under="/admin", allow=allow)(site)
                if let_in:
                    self.assertEqual(kept(ask.get("/admin/users")).content, b"the site")
                else:
                    self.kept_out(kept(ask.get("/admin/users")))
                self.assertEqual(kept(ask.get("/about")).content, b"the site")
        self.assertEqual(len(written.output), 1)
        self.assertIn("the session store is down", written.output[0])
        with self.assertRaises(TypeError):
            wall(under="/admin", allow=None)

    def test_the_decision_is_given_what_the_sites_sign_in_left_on_the_request(self):
        kept = wall(under="/admin", allow=lambda request: request.who == "staff")(site)
        asked = RequestFactory().get("/admin/users")
        asked.who = "staff"
        self.assertEqual(kept(asked).content, b"the site")
        asked.who = "customer"
        self.kept_out(kept(asked))

    def test_an_answer_of_the_sites_own_is_given_where_there_is_one_and_no_cache_may_keep_it(self):
        ask = RequestFactory()
        page = HttpResponse("nothing here", status=404, headers={"Cache-Control": "public, max-age=60"})
        own = wall(under="/admin", allow=lambda request: False, missing=lambda request: page)(site)
        answer = own(ask.get("/admin/users"))
        self.assertEqual((answer.content, answer.headers["Cache-Control"]), (b"nothing here", "private, no-store"))
        with self.assertLogs("site_paths", level="ERROR") as written:
            self.kept_out(wall(under="/admin", allow=lambda request: False, missing=failing)(site)(ask.get("/admin/users")))
        self.assertIn("the session store is down", written.output[0])

    def test_dots_where_a_route_has_a_parameter_do_not_lead_past_the_wall(self):
        kept = wall(under="/admin", allow=lambda request: False)(site)
        ask = RequestFactory()
        for asked in ("/admin/../users", "/admin/%2e%2e/users", "/admin/..;/users"):
            self.kept_out(kept(ask.get(asked)))

    def test_where_django_runs_on_asgi_the_decision_is_awaited_or_made_in_a_thread(self):
        async def in_time(request):
            return True

        async def late(request):
            await asyncio.sleep(1)
            return True

        ask = AsyncRequestFactory()
        with self.assertLogs("site_paths", level="ERROR") as written:
            for allow, let_in in ((in_time, True), (lambda request: True, True), (lambda request: False, False), (failing, False), (late, False)):
                kept = wall(under="/admin", allow=allow, patience=0.05)(site_awaited)
                answer = asyncio.run(kept(ask.get("/admin/users")))
                if let_in:
                    self.assertEqual(answer.content, b"the site")
                else:
                    self.kept_out(answer)
        self.assertEqual(len(written.output), 2)

    def test_where_the_decision_could_not_be_had_a_wall_with_a_pattern_gives_its_owners_own_answer_for_that(self):
        single = r"^/orders/[^/]+$"

        def try_again(request):
            return HttpResponse("try again in a moment", status=503, headers={"Cache-Control": "public, max-age=60", "Retry-After": "5"})

        async def late(request):
            await asyncio.sleep(1)
            return True

        def said(answer):
            return answer.status_code, answer.content, answer.headers["Cache-Control"], answer.headers.get("Retry-After")

        with self.assertLogs("site_paths", level="ERROR") as written:
            own = wall(match=single, allow=failing, undecided=try_again)(site)
            self.assertEqual(said(own(RequestFactory().get("/orders/17"))), (503, b"try again in a moment", "private, no-store", "5"))
            # Where Django runs on ASGI: a decision that failed, and one
            # that did not come.
            for allow in (failing, late):
                awaited = wall(match=single, allow=allow, undecided=try_again, patience=0.05)(site_awaited)
                self.assertEqual(said(asyncio.run(awaited(AsyncRequestFactory().get("/orders/17"))))[0], 503)
            # Where that answer fails, the caller is kept out.
            self.kept_out(wall(match=single, allow=failing, undecided=failing)(site)(RequestFactory().get("/orders/17")))
        self.assertEqual(len(written.output), 5)
        # A decision that was made, and was no.
        self.kept_out(wall(match=single, allow=lambda request: False, undecided=try_again)(site)(RequestFactory().get("/orders/17")))
        with self.assertRaises(TypeError):
            wall(under="/admin", allow=lambda request: False, undecided=try_again)
        with self.assertRaises(TypeError):
            wall(match=single, allow=lambda request: False, undecided="/try-again")

    def test_middleware_that_would_turn_the_walls_answer_into_a_redirect_has_to_come_after_it(self):
        # Django's own middleware looks at an answer that nothing is
        # there, and redirects where the path with a slash, or with a
        # language before it, is a route. Above the wall it would do so
        # for a route that is there and not for a name that is not.
        for above in (COMMON, LOCALE):
            with override_settings(MIDDLEWARE=[above, WALL]), self.assertRaises(ImproperlyConfigured) as refused:
                BaseHandler().load_middleware()
            self.assertIn(above.rsplit(".", 1)[1], str(refused.exception))
        with override_settings(MIDDLEWARE=[WALL, LOCALE, COMMON]):
            handler = BaseHandler()
            handler.load_middleware()
            ask = RequestFactory()
            # A route that is there with a slash, asked for without one,
            # and a name that is not there are answered alike. A page
            # outside the part is redirected as ever.
            there, not_there = handler.get_response(ask.get("/admin/reports")), handler.get_response(ask.get("/admin/qzvkp"))
            self.kept_out(there)
            self.assertEqual((there.status_code, there.content, there.headers.get("Location")), (not_there.status_code, not_there.content, not_there.headers.get("Location")))
            self.assertEqual(handler.get_response(ask.get("/about")).status_code, 301)


if __name__ == "__main__":
    unittest.main()
