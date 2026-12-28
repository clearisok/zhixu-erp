"""Compare the installed private engine's actual request shapes without network or stored accounts."""
import json
import os
from pathlib import Path
import socket
import sys
import tempfile


def offline(event, args):
    if event == "socket.connect" and args[0].family != socket.AF_UNIX:
        raise AssertionError("external_network_disabled")


sys.addaudithook(offline)
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "tools" / "ainuoke-bridge"))
from ainuoke_bridge.edge_reads import describe, build
from ainuoke_bridge.personal_tools import check_engine


class Checked(Exception):
    pass


def run():
    root = Path(os.environ["WO_ASSIST_ROOT"])
    check_engine(root)
    sys.path.insert(0, str(root))
    import erp
    import invoice
    import confirmation
    import review_remote as review
    import billing_remote as billing
    seen = []

    def intercept(method, path, headers, **kw):
        assert headers["Token"] == "synthetic"
        body = kw["params"] if method == "GET" else json.loads(kw["data"])
        op, args = describe(method, path, body)
        assert build(op, args) == (method, path, body)
        seen.append(op)
        if op == "profile":
            return {"userId": "1", "userName": "Synthetic", "realName": "Example", "deptId": "2"}
        raise Checked()

    erp._exchange = intercept
    session = {"token": "synthetic"}
    calls = [
        lambda: confirmation.operator(session),
        lambda: erp.fabric_rows(session, "10", "M"),
        lambda: erp.fabric_rows(session, "11", "F"),
        lambda: invoice.read_form(session, {"业务行 ID": "15"}),
        lambda: billing.payment_form(session, {"id": 123}, {}),
        lambda: erp.query(session, erp.INVOICE, "Example"),
        lambda: erp.query(session, erp.CONTRACT["M"], "M1234567"),
        lambda: erp.query(session, erp.CONTRACT["F"], "F1234567"),
        lambda: review._query(session, {}, erp.INVOICE, ["12345678", "99887766"]),
        lambda: review._query(session, {}, review.PAYABLES, ["Example"]),
        lambda: review._query(session, {}, billing.PAY_REPORT, ["Example"]),
        lambda: billing.by_pp(session, "PP1234567", billing.PAY_REPORT, {}),
        lambda: billing.by_pp(session, "PP1234567", erp.INVOICE, {}),
    ]
    for call in calls:
        try:
            call()
        except Checked:
            continue
        raise AssertionError("missing_exchange")
    assert set(seen) == {"report", "form", "profile", "department", "attachments"}
    print("edge_engine_read_shapes", len(seen))


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as tmp:
        os.environ["DATA_DIR"] = tmp
        run()
