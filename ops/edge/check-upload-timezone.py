"""Offline smoke test for the installed reader. Run via /tool-runtime/bin/python3 -IB -."""
from datetime import datetime, timedelta, timezone
from pathlib import Path
import sys
from zoneinfo import ZoneInfo


def offline(event, args):
    if event in ("socket.connect", "socket.getaddrinfo", "sqlite3.connect"):
        raise RuntimeError("offline check only")


def main():
    sys.addaudithook(offline)
    zone = ZoneInfo("Asia/Shanghai")
    rollover = datetime(2026, 12, 31, 16, tzinfo=timezone.utc).astimezone(zone)
    if rollover.utcoffset() != timedelta(hours=8) or rollover.isoformat() != "2027-01-01T00:00:00+08:00":
        raise RuntimeError("unexpected Shanghai local date")

    # Use the same verified engine as the reader. No session or live queue.
    sys.path.insert(0, "/next/tools/ainuoke-bridge")
    from ainuoke_bridge.personal_tools import check_engine
    source = Path("/tool-source")
    check_engine(source)
    sys.path.insert(0, str(source))
    import fabric
    import pymupdf

    with pymupdf.open() as doc:
        doc.new_page()
        pdf = doc.tobytes()
    for prefix in ("M", "F"):
        number = prefix + "26000012"
        record = {"合同编号": number, "主单 ID": "1", "附件数量": "0", "报表附件标记": "未上传"}
        lookup = dict(report=fabric.CONTRACT[prefix], records=[record], matched=True,
                      attachment_status="empty", attachments=[])
        mime, body = fabric.specimen(number, lookup, pdf)
        if not mime.startswith("multipart/form-data;") or pdf not in body:
            raise RuntimeError("attachment preparation failed")
    print("Asia/Shanghai OK, synthetic M and F attachments prepared offline")


if __name__ == "__main__":
    main()
