"""The public session owner may service one cost request between scheduled runs."""
import json
import os
from pathlib import Path
import sys
import unicodedata

from .edge_guard import ROLE, allow_input
from .selected_source_once import reject_secret_values


def handle(owner, data, policy):
    if (os.environ.get(ROLE) != "public" or policy != "integrity-v2" or not allow_input(data)
            or data.get("mode") != "catalog-discovery" or data.get("contracts") != []
            or set(data) != {"baseUrl", "username", "password", "contracts", "mode", "transportPolicy", "nextCost"}):
        raise ValueError("edge_cost")
    style = data["nextCost"]
    if not isinstance(style, str) or not 1 <= len(style) <= 100 or any(
        c not in " ./\\()+_&-" and unicodedata.category(c)[0] not in "LN" for c in style
    ):
        raise ValueError("edge_style")
    owner.bind(data)
    root = str(Path(__file__).resolve().parents[2] / "cost")
    if root not in sys.path:
        sys.path.insert(0, root)
    import read_style
    lines = []
    os.environ[ROLE] = "cost"
    try:
        read_style.run({"style": style}, Path("/private"), owner=owner, output=lines.append)
    finally:
        os.environ[ROLE] = "public"
    reject_secret_values(lines, [data["password"]] + ([owner.session.jwt_token] if owner.session else []))
    if len(json.dumps(lines, ensure_ascii=False).encode()) > 12_000_000:
        lines = [{"error": "limit"}]
    print(json.dumps({"schemaVersion": "ainuoke-session-diagnostics.v1", "requests": [], "cost": lines},
                     ensure_ascii=False, separators=(",", ":")), flush=True)
