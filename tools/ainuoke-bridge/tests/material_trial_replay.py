"""Transport for a sealed evidence set. Never authenticates or opens a socket."""
import json
import sys

from ainuoke_bridge.reliable_capture import collect_reliable


class ArchiveTransport:
    def __init__(self, payload):
        self.directory = payload["directory"]
        self.reports = {}
        for report in payload["reports"]:
            key = (report["id"], report["target"])
            if key in self.reports:
                raise ValueError("duplicate archived query")
            self.reports[key] = report["rows"]

    def request(self, **request):
        if request["method"] == "GET":
            return {"data": {"isOk": True, "jwtToken": "synthetic-token-value",
                             "sessionId": "synthetic-session-value"}}
        body = request["body"]
        report = str(body["reportId"])
        query = body["sqlCdtn"]
        page, size = query["pageIndex"], query["pageSize"]
        if report == "6086103":
            rows = self.directory
        else:
            # Missing evidence is a failed read, never a fabricated empty report.
            rows = self.reports[(report, query["conditionList"][0]["compareValue"])]
        items = rows[(page-1)*size:page*size]
        return {"reObj": {"isOk": True}, "dataList": json.dumps({"rows": items}, ensure_ascii=False),
                "dataCount": len(rows), "pageIndex": 0, "pageSize": 0}


if __name__ == "__main__":
    data = json.load(sys.stdin)
    events = []
    capture = collect_reliable(data["config"], transport=ArchiveTransport(data), diagnostics=events)
    json.dump({"schemaVersion": "ainuoke-request-diagnostics.v1", "capture": capture,
               "requests": events}, sys.stdout, ensure_ascii=False)
