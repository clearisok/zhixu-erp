"""Next-side opaque handles. The private tool interpreter never receives a JWT."""
import base64
import json
import os
import re
from uuid import UUID, uuid4

from .edge_channel import call, PERMISSIONS, message_limit
from .edge_reads import describe, require


def request(input_, timeout=5):
    try:
        return call(input_, timeout)
    except Exception:
        return {"error": "unavailable"}


class RemoteSessions:
    def __init__(self):
        self.active = {}

    def drop(self, actor):
        generation = self.active.pop(actor, None)
        if generation:
            request(dict(actor=actor, generation=generation, action="drop"))

    def dispatch(self, message):
        actor, action = message["actor"], message["action"]
        require(str(UUID(actor)) == actor)
        if action == "drop":
            self.drop(actor)
            return "idle"
        if action == "view":
            key = self.active.get(actor)
            if not key:
                return "idle"
            reply = request(dict(actor=actor, generation=key, action=action))
            if reply.get("status") == "connected" and self.active.get(actor) == key:
                return "connected"
            # Timeouts, lost replies and a fenced link prove neither expiry
            # nor consent to another login. Keep the handle but fail closed.
            if self.active.get(actor) != key or reply != {"status": "idle", "error": "expired"}:
                return "unavailable"
            self.active.pop(actor, None)
            return "idle"
        require(action == "login")
        self.drop(actor)
        key = message["generation"]
        require(str(UUID(key, version=4)) == key)
        reply = request(message, 14.5)
        if reply == {"error": "login_busy"}:
            return "busy"
        status = reply.get("status")
        if status == "connected":
            self.active[actor] = key
        return status if status in ("connected", "seats", "rejected") else "unavailable"

    def plan_draft(self, actor, generation, request_id, plan):
        """The fixed business request never contains an ERP request body or URL."""
        from .plan_draft import valid_request_id, validate_plan
        if (os.environ.get("TOOL_PLAN_DRAFTS") != "1" or os.environ.get("WEAVEOPS_EDGE_ONLY") != "1"
                or not generation or self.active.get(actor) != generation):
            return dict(state="rejected", pp="", message="本人连接或开票建单权限不可用。")
        require(str(UUID(actor)) == actor and valid_request_id(generation) and valid_request_id(request_id))
        validate_plan(plan)
        msg = dict(actor=actor, generation=generation, action="plan-draft", requestId=request_id, plan=plan)
        if len(json.dumps(msg, ensure_ascii=False, separators=(",", ":")).encode()) > 512 * 1024:
            return dict(state="rejected", pp="", message="开票来源明细过多，请分批核对。")
        reply = request(msg, 182)
        if (self.active.get(actor) == generation and type(reply) is dict and
                set(reply) == {"state", "pp", "message"} and reply["state"] in ("draft", "rejected", "uncertain")
                and type(reply["pp"]) is str and re.fullmatch(r"(?:PP[0-9]{7})?", reply["pp"])
                and (reply["state"] != "draft" or reply["pp"])
                and (reply["state"] != "rejected" or not reply["pp"])
                and type(reply["message"]) is str and len(reply["message"]) <= 300):
            return reply
        return dict(state="uncertain", pp="", message="未收到内网建单回执，请先核实原单，勿重复生成。")

    def cancel_upload(self, actor, generation, request_id):
        from .plan_draft import valid_request_id
        if (os.getenv("TOOL_EDGE_UPLOADS") == "1" and os.getenv("WEAVEOPS_EDGE_ONLY") == "1"
                and valid_request_id(generation) and valid_request_id(request_id)
                and self.active.get(actor) == generation):
            request(dict(action="cancel-upload", actor=actor, generation=generation, requestId=request_id), 3)

    def tool_write(self, actor, generation, action, payload, *, request_id=None):
        """One non-retriable request, scoped to the session that checked the document."""
        from .plan_draft import valid_request_id
        unavailable = {"error": "unavailable"}
        if (action not in ("review-draft", "upload") or os.getenv(PERMISSIONS[action]) != "1" or
                os.getenv("WEAVEOPS_EDGE_ONLY") != "1" or not valid_request_id(generation) or
                self.active.get(actor) != generation):
            return unavailable
        require(str(UUID(actor)) == actor and type(payload) is dict)
        if request_id is not None:
            require(action == "upload" and valid_request_id(request_id))
        msg = dict(action=action, actor=actor, generation=generation, requestId=request_id or str(uuid4()), payload=payload)
        if len(json.dumps(msg, ensure_ascii=False, separators=(",", ":")).encode()) > message_limit(action):
            return unavailable
        reply = request(msg, 182)
        if self.active.get(actor) != generation or type(reply) is not dict:
            return unavailable
        return reply

    def payment(self, actor, generation, op, args):
        import erp
        require(os.getenv("WEAVEOPS_EDGE_ONLY") == "1" and op in ("payment-open", "payment-next")
                and generation and self.active.get(actor) == generation)
        reply = request(dict(actor=actor, generation=generation, action="read", op=op, args=args), 92)
        if self.active.get(actor) != generation or reply.get("error") == "expired":
            raise erp.Expired("本人连接已变化，请重新核对。")
        require("error" not in reply)
        return reply

    def exchange(self, actor, generation, method, path, headers, *, decode=None, **kwargs):
        import erp
        try:
            require(self.active.get(actor) == generation and generation and
                    headers.get("Authorization") == headers.get("Token") == generation)
            if method == "GET":
                require(set(kwargs) == {"params"})
                body = kwargs["params"]
            else:
                require(set(kwargs) == {"data"})
                body = json.loads(kwargs["data"])
            op, args = describe(method, path, body)
            response = request(dict(action="read", actor=actor, generation=generation, op=op, args=args), 30)
            if self.active.get(actor) != generation or response.get("error") == "expired":
                raise erp.Expired("本人连接已变化，请重新核对。")
            raw = base64.b64decode(response["body"], validate=True)
            require(0 < len(raw) <= 4 * 1024 * 1024)
            return (decode or erp.loads)(raw)
        except erp.Expired:
            raise
        except Exception:
            raise erp.Stop("未能完成内网只读查询，请稍后重新核对。") from None
