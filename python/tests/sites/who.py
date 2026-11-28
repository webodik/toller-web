"""Who a caller of the small sites is: the staff, a customer or a stranger.

Each site reads it from the cookie, as a site's sign-in would.
"""

STAFF = "session=of-the-staff"
CUSTOMER = "session=of-a-customer"
ROUTES = ("/admin/users", "/admin/export.csv")


def of(cookie):
    """`staff`, `customer` or `None` for what a request's cookie header says."""
    return {STAFF: "staff", CUSTOMER: "customer"}.get(cookie or "")


def status_for(who):
    """What a staff's route answers each kind of caller with."""
    return {"staff": 200, "customer": 403}.get(who, 401)
