"""Who a caller of the small sites is: the staff, a customer, another customer or a stranger.

Each site reads it from the cookie, as a site's sign-in would. Each of
the two customers has an order, which the sites keep single with a wall
of its own.
"""

import re

STAFF = "session=of-the-staff"
CUSTOMER = "session=of-a-customer"
OTHER = "session=of-another-customer"
ROUTES = ("/admin/users", "/admin/export.csv")
# An order of each customer's: whose it is, and what its page says.
ORDERS = {"17": ("customer", "A-1042"), "18": ("another", "B-2001")}
# Numbers that no order has.
NO_ORDERS = ("/orders/990001", "/orders/990002")
# Single orders, and not the list at /orders.
SINGLE_ORDERS = r"^/orders/[^/]+$"


def of(cookie):
    """`staff`, `customer`, `another` or `None` for what a request's cookie header says."""
    return {STAFF: "staff", CUSTOMER: "customer", OTHER: "another"}.get(cookie or "")


def status_for(who):
    """What a staff's route answers each kind of caller with."""
    return {"staff": 200, "customer": 403, "another": 403}.get(who, 401)


def order_for(who, number):
    """What an order's page answers, or nothing where no order has the number.

    The weak spot of the small sites: it asks whether somebody is signed
    in, and not whose the order is.
    """
    if number not in ORDERS:
        return None
    return (200, f"order {ORDERS[number][1]}") if who else (401, "sign in")


def may_read(who, path):
    """The site's rule for a single order: its owner reads it, and the staff.

    It says yes only to a path as the order's route reads it, so that
    any other spelling of one is kept from everybody.
    """
    found = re.fullmatch(r"/orders/(\d+)", path)
    return bool(found) and found[1] in ORDERS and who in ("staff", ORDERS[found[1]][0])
