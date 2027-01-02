"""One-shot, optional tail of a completed material read. Never a standalone source."""
from dataclasses import dataclass
from http.client import HTTPException
import json
import os
from time import monotonic
from uuid import UUID

from .ainuoke_client import AinuokeClientError
from .next_logistics import transport_problem
from .selected_source_once import BudgetTransport, Refused
from .server_source import ProtectedTransport

MAX_REQUESTS = 420
MAX_BYTES = 256 * 1024 * 1024
MAX_SECONDS = 300
PAGE_BYTES = 4 * 1024 * 1024
PACK_SECONDS = 12


def retry_reserve(meter):
    # The SDK counts only a completed JSON response in bytes. A retry may
    # follow a partially transferred page, whose exact length is unknown.
    return PAGE_BYTES * max(0, meter.reports - int(meter.bytes > 0))


@dataclass
class Pending:
    request: str
    materials: dict
    session: object
    requests: int
    traffic: int
    elapsed: float


def stage(window, owner, request, materials, requests, traffic, started):
    if (os.getenv("WEAVEOPS_NEXT_DOMESTIC_ISSUES") != "1" or window.owner is not owner
            or not isinstance(request, str) or str(UUID(request, version=4)) != request):
        raise ValueError("ledger_identity")
    window.pending_issues = Pending(request, materials, owner.session, requests, traffic, monotonic() - started)


def finish(window, owner, request, data, transport=None):
    pending = getattr(window, "pending_issues", None)
    if window:
        window.pending_issues = None  # Consume before the first attempt, including failures.
    if (not pending or pending.request != request or window.owner is not owner
            or pending.session is not owner.session or owner.stopped or not owner.valid()
            or os.getenv("WEAVEOPS_NEXT_DOMESTIC_ISSUES") != "1"):
        raise ValueError("ledger_scope")

    # The intervening invoice, declaration and tracking reports have their
    # own budgets. Only the unused active share of 6087051 can fund this tail.
    started = monotonic()
    deadline = min(window.expires, started + MAX_SECONDS - pending.elapsed) - PACK_SECONDS
    raw = transport or ProtectedTransport(PAGE_BYTES)

    def budget():
        if monotonic() >= deadline:
            raise Refused("selected_source_timeout")
        if pending.requests >= MAX_REQUESTS:
            raise Refused("selected_source_request_limit")
        # Reserve a full response per possible attempt, including SDK retries.
        available = (MAX_BYTES - pending.traffic) // PAGE_BYTES
        if available < 1:
            raise Refused("selected_source_response_limit")
        meter = BudgetTransport(data["baseUrl"], raw, monotonic,
                                min(3, MAX_REQUESTS - pending.requests, available))
        meter.deadline, meter.authenticated = deadline, True
        return meter

    def account(meter):
        pending.requests += meter.reports
        pending.traffic += meter.bytes + retry_reserve(meter)

    reason = None
    try:
        from .next_issues import capture
        issues = capture(request, pending.materials, window, owner, data, budget, account)
        if len(json.dumps(issues, ensure_ascii=False).encode("utf8")) > 16 * 1024 * 1024:
            reason = "size"
        if monotonic() >= deadline:
            reason = "timeout"
    except (ValueError, AinuokeClientError, Refused, TimeoutError, HTTPException) as exc:
        problem = transport_problem(exc)
        if problem in ("auth_expired", "source_tls_untrusted", "selected_source_secret_reflection"):
            owner.stop()
            return dict(problem=problem)
        if isinstance(exc, Refused):
            reason = {"selected_source_request_limit": "requests", "selected_source_response_limit": "bytes",
                      "selected_source_timeout": "timeout"}.get(exc.code)
            if not reason:
                raise
        elif isinstance(exc, ValueError):
            reason = {"ledger_changed": "changed", "ledger_limit": "timeout", "ledger_identity": "identity",
                      "ledger_page": "page", "logistics_report": "report"}.get(str(exc))
            if not reason:
                raise  # Includes edge operations, lease and audit failures.
        else:
            reason = "timeout" if isinstance(exc, TimeoutError) else "unavailable"
    if owner.stopped or pending.session is not owner.session or not owner.valid():
        owner.stop()
        return dict(problem="auth_expired")
    if reason:
        issues = dict(version=1, requestId=request, rows=[])
    return dict(issues=issues, reason=reason, requests=pending.requests, bytes=pending.traffic,
                activeMs=round(1000 * (pending.elapsed + monotonic() - started)))
