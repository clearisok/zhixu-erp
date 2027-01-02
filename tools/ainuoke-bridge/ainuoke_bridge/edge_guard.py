"""Last hop guard for the isolated Next deployment, before every HTTP attempt."""
import hashlib
import json
import os
from pathlib import Path
import re
import time
import unicodedata

from .ainuoke_client import AinuokeClient

POLICY = "next-intranet-284-v1"
PIN = "691d89ae50b811e85ea315abfae0f4e4b8c5b3cecfaaced7296fd4391adfa92d"
ROLE = "WEAVEOPS_EDGE_ROLE"
UPLOAD_GRANT = Path("/private/allow-uploads")
REVIEW_GRANT = Path("/private/allow-review-drafts")
DRAFT_GRANT = Path("/private/allow-plan-drafts")
LEASE = Path("/run/edge/lease.json")
BUDGET = Path("/edge-state/probe")
AUDIT = BUDGET.parent / "audit"
DIRECTORY = "6086103"
MATERIAL = frozenset("6086103 6087105 6087051 6086405 6086408 6086875 6086354 6086257 6086259".split())
PUBLIC = MATERIAL | frozenset("6087047 6086930 6087119 6086020".split())
COST = frozenset("6086103 6087105 6087051 6086979 6086405 6086408 6086913 6086356 6086987 6087062 6086257 6087047".split())


def exact(value):
    return isinstance(value, str) and hashlib.sha256(value.encode()).hexdigest() == PIN


def origin():
    value = Path("/private/edge-origin").read_text().strip()
    if not exact(value):
        raise ValueError("edge_origin")
    return value


def account(user):
    return hashlib.sha256(unicodedata.normalize("NFKC", user).strip().casefold().encode()).hexdigest()


def allow_input(data):
    role = os.environ.get(ROLE)
    if not role:
        return False
    if (role not in ("public", "verify") or data.get("mode") not in ("catalog-discovery", "catalog-contracts")
            or data.get("transportPolicy") != POLICY or not exact(data.get("baseUrl"))):
        raise ValueError("edge_input")
    return True


def charge(folder, category, now):
    """A durable slot is spent before opening the connection, including failed attempts."""
    limits = {"login": 2, "directory": 56, "detail": 8, "cost": 8}
    start = int((folder / "start").read_text())
    if not start <= now < start + 900_000:
        raise ValueError("edge_validation_expired")
    for i in range(limits[category]):
        try:
            with (folder / (category + "-" + str(i))).open("xb") as f:
                f.write(str(now).encode("ascii"))
                f.flush()
                os.fsync(f.fileno())
        except FileExistsError:
            continue
        fd = os.open(folder, os.O_RDONLY | os.O_DIRECTORY)
        try:
            os.fsync(fd)
        finally:
            os.close(fd)
        return (start + 900_000 - now) / 1000
    raise ValueError("edge_validation_budget")


def check(url, method, body, timeout, *, draft=None, payment=None):
    role = os.environ.get(ROLE)
    if not role:
        if draft is not None or payment is not None or exact(url.split("/kaijin/")[0]):
            raise ValueError("edge_role")
        return timeout
    if role not in ("verify", "verify-cost", "public", "cost", "personal"):
        raise ValueError("edge_role")
    base = origin()
    now = time.time_ns() // 1_000_000
    lease = json.loads(LEASE.read_bytes())
    pin = os.environ.get("WEAVEOPS_EDGE_GRANT", "")
    if (not re.fullmatch("[0-9a-f]{64}", pin) or lease["grant"] != pin
            or not re.fullmatch("[0-9a-f]{64}", lease.get("publicUser", ""))
            or lease["role"] != role or not now < lease["until"] <= now + 90_000
            or not lease["issued"] <= now < lease["issued"] + 30_000
            or Path("/private/revoked").exists()):
        raise ValueError("edge_lease")
    remaining = (lease["until"] - now) / 1000 - 2
    if remaining < 1:
        raise ValueError("edge_lease")
    if payment is not None:
        from .edge_payment import PaymentRead
        if (role != "personal" or type(payment) is not PaymentRead or draft is not None or
                not exact(base) or not url.startswith((base + "/kaijin/", base + "/kaijinreport/"))):
            raise ValueError("edge_payment")
        kind = payment.consume(method, url[len(base):], body)
    elif draft is not None:
        from .edge_plan import Draft
        from .edge_review import ReviewDraft
        from .edge_upload import Upload
        # Each command owns a separate permission, even when two commands
        # use the same upstream form. A subclass cannot claim another grant.
        capability = {
            Draft: ("WEAVEOPS_PLAN_DRAFTS", DRAFT_GRANT, "plan-"),
            ReviewDraft: ("WEAVEOPS_EDGE_REVIEW_DRAFTS", REVIEW_GRANT, "review-"),
            Upload: ("WEAVEOPS_EDGE_UPLOADS", UPLOAD_GRANT, "upload-"),
        }.get(type(draft))
        if (role != "personal" or not capability or os.getenv(capability[0]) != "1" or
                capability[1].read_text().strip() != pin or
                not url.startswith(base + "/kaijin/") or not exact(base)):
            raise ValueError("edge_write")
        kind = capability[2] + draft.consume(method, url[len(base):], body, lease)
    elif method == "GET" and url == base + AinuokeClient.LOGIN_PATH:
        # The collector identity pins non-personal roles. Personal logins use
        # their own credentials even when the ERP username is the same.
        username = body.get("userName")
        if (body.get("isCoverLogin") != "false" or not isinstance(username, str) or not username.strip()
                or (role != "personal" and account(username) != lease["publicUser"])):
            raise ValueError("edge_login")
        kind = "login"
    elif role == "personal" and url.startswith(base + "/kaijin/"):
        from .edge_reads import describe
        describe(method, url[len(base):], body)
        kind = "personal"
    elif method == "POST" and url == base + AinuokeClient.REPORT_PATH:
        report = str(body.get("reportId"))
        allowed = {"public": PUBLIC, "cost": COST, "verify-cost": COST, "verify": MATERIAL}
        if role == "public" and report in ("6086913", "6086356"):
            from .next_issues import permitted
            if os.getenv("WEAVEOPS_NEXT_DOMESTIC_ISSUES") != "1" or not permitted(body):
                raise ValueError("edge_operation")
        elif report not in allowed.get(role, ()):
            raise ValueError("edge_operation")
        kind = "cost" if role.endswith("cost") else "directory" if report == DIRECTORY else "detail"
    else:
        raise ValueError("edge_operation")
    if role.startswith("verify"):
        remaining = min(remaining, charge(BUDGET, kind, now))
    # Attempts only. Never persist URL, arguments, identifiers, or a session.
    # One read owner per service. Fail closed if the audit cannot be appended.
    path = AUDIT / (str(now // 86_400_000) + ".attempts")
    record = f"{now} {role} {kind}\n".encode("ascii")
    fd = os.open(path, os.O_APPEND | os.O_CREAT | os.O_WRONLY | os.O_NOFOLLOW, 0o600)
    try:
        if os.fstat(fd).st_size >= 8 * 1024 * 1024 or os.write(fd, record) != len(record):
            raise ValueError("edge_audit")
        if kind == "login" or draft is not None:
            os.fsync(fd)
    finally:
        os.close(fd)
    return min(timeout, remaining)
