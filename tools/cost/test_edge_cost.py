import io
import json
import os
from pathlib import Path
import unittest
from unittest.mock import patch

import serve_next
import read_style
from ainuoke_bridge import edge_cost
from ainuoke_bridge.capture_session import CaptureSession


class EdgeCostTests(unittest.TestCase):
    def test_private_channel_sends_only_style_and_requires_unchanged_schedule(self):
        lines = [{"done": 1, "total": 3}, {"result": {"style": "SYN-1"}}]
        with patch("ainuoke_bridge.edge_channel.call", return_value={"lines": lines}) as request:
            sent = []
            serve_next.remote("SYN-1", sent.append, lambda pin="plan": pin)
            self.assertEqual([json.loads(x) for x in sent], lines)
            request.assert_called_once_with({"action": "cost", "style": "SYN-1"}, serve_next.LIMIT)
            def stopped(previous=None):
                if previous:
                    raise serve_next.Unavailable("busy")
                return "plan"
            with self.assertRaises(serve_next.Unavailable):
                serve_next.remote("SYN-1", sent.append, stopped)
            self.assertEqual(len(sent), 2)
            request.return_value = {"lines": [lines[-1], lines[-1]]}
            with self.assertRaises(ValueError):
                serve_next.remote("SYN-1", sent.append, lambda pin="plan": pin)
            self.assertEqual(len(sent), 2)

    def test_public_session_only_never_concurrent_login(self):
        owner = CaptureSession()
        data = dict(baseUrl="synthetic", username="example", password="dummy-password",
                    mode="catalog-discovery", contracts=[], transportPolicy="synthetic", nextCost="SYN")
        owner.bind(data)
        from types import SimpleNamespace
        owner.accept(SimpleNamespace(jwt_token="dummy-token", session_id="dummy-session"))
        out = io.StringIO()
        def secret(path):
            return data[path.name]
        with patch.object(Path, "read_text", secret), patch.object(edge_cost, "allow_input", return_value=True), \
             patch("ainuoke_bridge.edge_guard.origin", return_value="synthetic"), \
             patch.object(read_style, "AinuokeClient") as client, patch.object(read_style, "collect", return_value={"ok": True}), \
             patch.dict(os.environ, WEAVEOPS_EDGE_ROLE="public"), patch("sys.stdout", out):
            edge_cost.handle(owner, data, "integrity-v2")
            client.return_value.login.assert_not_called()
            self.assertEqual(os.environ["WEAVEOPS_EDGE_ROLE"], "public")
            self.assertEqual(json.loads(out.getvalue())["cost"], [{"result": {"ok": True}}])
            with self.assertRaises(ValueError):
                edge_cost.handle(owner, {**data, "nextCost": "http://invalid"}, "integrity-v2")
            with self.assertRaises(ValueError):
                edge_cost.handle(owner, {**data, "username": "other"}, "integrity-v2")
            os.environ["WEAVEOPS_EDGE_ROLE"] = "verify"
            with self.assertRaises(ValueError):
                edge_cost.handle(owner, data, "integrity-v2")
