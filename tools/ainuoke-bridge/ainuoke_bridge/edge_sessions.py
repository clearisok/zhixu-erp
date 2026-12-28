"""Next-side opaque handles. The private tool interpreter never receives a JWT."""
import base64
import json
from uuid import UUID

from .edge_channel import call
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
            self.drop(actor)
            return "idle"
        require(action == "login")
        self.drop(actor)
        key = message["generation"]
        require(str(UUID(key, version=4)) == key)
        status = request(message, 14.5).get("status")
        if status == "connected":
            self.active[actor] = key
        return status if status in ("connected", "seats", "rejected") else "unavailable"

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
