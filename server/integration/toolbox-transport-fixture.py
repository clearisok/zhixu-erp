"""Transport fixture for disposable local integration tests. No outgoing network."""
import os
import socket
import sys
from pathlib import Path


def offline(event, args):
    if event == "socket.connect" and args[0].family != socket.AF_UNIX:
        raise AssertionError("external_network_disabled")


sys.addaudithook(offline)
sys.path.insert(0, str(Path.cwd()))
from ainuoke_bridge import personal_tools  # noqa: E402


class TestTransport:
    def request(self, **request):
        name = request["body"]["userName"]
        if name not in ("sample-one", "sample-two"):
            return {"data": {"isOk": False}}
        return {"data": {"isOk": True, "jwtToken": "test-" + name,
                         "sessionId": "disposable"}}


class IsolatedDesk(personal_tools.PersonalDesk):
    def prepare(self):
        super().prepare()
        import erp
        import review
        import review_remote
        # The lookup result lets the caller verify account isolation without
        # exposing the upstream session or any user-supplied data.
        def lookup(bound, _task):
            return {"fixture": {"test-sample-one": 1, "test-sample-two": 2}[bound["token"]]}
        erp.lookup = lookup

        # The installed engine's synthetic PDF declares Buyer / Vendor. Exercise
        # its full PDF reader and matcher, with an offline, empty vendor ledger.
        review.COMPANY = "Buyer"

        def collect(bound, query):
            assert bound["token"] in ("test-sample-one", "test-sample-two")
            assert query["supplier"] == "Vendor"
            assert query["total"] == "30.00"
            return {"open": [], "history": None, "used": {}, "matching": []}

        review_remote.collect_review = collect


if __name__ == "__main__":
    assert os.environ["TOOL_READ_ONLY"] == "1"
    personal_tools.PersonalDesk = IsolatedDesk
    personal_tools.main(personal_tools.PersonalSessions(transport=TestTransport))
