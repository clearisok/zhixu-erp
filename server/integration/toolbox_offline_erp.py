"""Offline upstream for the opt-in document engine integration tests.

Use the installation's synthetic, in-memory wire replies. No login, receipt,
permission, matching or queue logic is replaced in the application under test.
"""
import json
import os
from pathlib import Path
import sys
import time


class OfflineERP:
    def __init__(self):
        self.root = Path(os.environ["DATA_DIR"])

    def start(self, *, plan_only=False):
        sys.path.insert(0, str(Path(os.environ["TOOL_SOURCE"]) / "tests"))
        from test_draft_remote import WorkflowTest
        # Only synthetic identities and amounts. Reuse the engine's test form
        # schemas and report builders, undo its unit-test patches immediately.
        (self.root / "offline-events").touch(mode=0o600)
        if not plan_only:
            from test_batch import ERP
            self.upload = ERP()
        self.draft = WorkflowTest()
        try:
            self.draft.setUp()
        finally:
            self.draft.doCleanups()
        for row in (self.draft.main, self.draft.head):
            row.update(SupplierShortName="Vendor")
        for row in self.draft.details + self.draft.payable:
            key = row["DocumentID"]
            qty = 4 if key == 43 else 1
            amount = str(qty * 5) + ".00"
            row.update(
                SupplierName="Vendor", itemno=2 if key == 43 else 1,
                bgname="Fabric", bgQtyUnit="kg", OutStoreNum=qty, bgNum=qty,
                BGAmount=25, Price="5.00", kpNum=qty, kpamount=amount,
                PayAmount=amount, GoodsAmount=amount, cgGoodsAmount=amount,
            )

        for row in self.draft.payable:
            row.update(DZType="未对账", xzzt="未限制")
            # The browser fixture's source and workbook have six places.
            # The newly generated PP exposes two. Keep the raw snapshot intact.
            if not plan_only and row["DocumentID"] == 42:
                row["BGAmount"] = "25.004999"

    def record(self, account, action):
        with (self.root / "offline-events").open("a") as out:
            print(account, action, file=out, flush=True)

    def exchange(self, method, path, headers, **kwargs):
        import confirmation
        import erp
        import fabric
        import invoice
        from flask import has_request_context, request
        from test_draft_action import ACTOR

        # Reject unknown identities even if a test accidentally tries a real one.
        token = headers.get("Token") or kwargs.get("params", {}).get("token")
        account = {"test-sample-one": 1, "test-sample-two": 2}[token]
        readback = has_request_context() and request.path == "/api/plan-readback"
        importing = has_request_context() and request.path == "/api/plan-existing"
        checking = readback or importing or has_request_context() and request.path == "/api/plan-check"
        plan = checking or has_request_context() and request.path == "/api/plan-draft"
        if checking and path not in (confirmation.PROFILE, confirmation.DEPT, erp.REPORT_PATH, invoice.LOAD):
            self.record(account, "draft-forbidden")
            raise AssertionError("non_read_in_plan_check")
        if readback:
            assert request.headers.get("X-Plan-Readback") == "1"
            assert not any(h in request.headers for h in ("X-Plan-Drafts", "X-Plan-Check", "X-Tool-Writes"))
            if path == erp.REPORT_PATH:
                query = json.loads(kwargs["data"])
                condition, = query["sqlCdtn"]["conditionList"]
                assert query["reportId"] == 6086359 and condition["fieldName"] == "BillNo"
                assert condition["compareValue"] == self.draft.head["BillNo"]
            if path == invoice.LOAD:
                query = json.loads(kwargs["data"])
                assert query["formId"] == "6087488" and query["dataId"] == int(self.draft.head["id"])
        is_review = plan or has_request_context() and request.path.startswith("/api/review")
        if plan:
            assert path not in (invoice.UPLOAD, fabric.UPLOAD_PATH)
            if path == erp.REPORT_PATH:
                assert json.loads(kwargs["data"])["reportId"] in (6086359, 6086934)
        scenario = self.root / "offline-scenario"
        fault = scenario.read_text().strip() if scenario.exists() else ""
        if not plan and fault == "removed contract":
            self.upload.confirmed.add("94")
        if not plan and fault == "paired invoices":
            from billing_remote import COMPANY
            self.upload.invoice_rows = [
                dict(id=i, CompanyName=COMPANY, SupplierName="Vendor", BillNo="AP7",
                     kpNum=qty, KPAmount=amount, bgQtyUnit="kg", BGName="Fabric",
                     InvoiceNo=ref, InvoiceDate="2025-02-03")
                for i, qty, amount, ref in [(35, 2, "10.00", "A1"), (36, 4, "20.00", "A2")]
            ]
            for row in self.draft.payable + self.draft.details:
                if row["DocumentID"] == 43:
                    row["InvoiceNo"] = "A2"
        if importing:
            assert request.headers.get("X-Plan-Existing") == "1"
            assert "X-Plan-Drafts" not in request.headers
            if fault.startswith("manual"):
                self.draft.created = True
            if fault == "manual large" and len(self.draft.details) == 3:
                first = self.draft.details[-1]
                self.draft.details = [dict(first, id=3000+i, DocumentID=2000+i, InvoiceNo=f"TEST-{1+i//10}",
                                           BGAmount="10.00") for i in reversed(range(67))]
            if fault == "manual adjusted":
                for d in self.draft.details:
                    if d["DocumentID"] in (41, 42):
                        adjust, pay = ("1.00", "6.00") if d["DocumentID"] == 41 else ("-1.00", "4.00")
                        d.update(tzamount=adjust, PayAmount=pay, kpamount=pay, GoodsAmount=pay, UnPaidAmount=pay)
                self.draft.main.update(TotalMoney="30.00", PaymentType="电汇")
                self.draft.head.update(self.draft.main)
            if fault == "manual other":
                self.draft.main.update(creatorId=3)
            if fault == "manual method":
                self.draft.main.update(PaymentType="支票")
        if plan and fault == "manual changed":
            self.draft.main.update(Remark="Updated")
        if plan and fault in ("mixed", "manual mixed"):
            for row in self.draft.payable + self.draft.details:
                if row["DocumentID"] == 43:
                    row.update(InvoiceNo="样衣", itemno=None, bgNum="", BGAmount=None)
        if path == confirmation.PROFILE:
            self.record(account, "review-profile" if is_review else "document-profile")
            if fault == "hold-preflight":
                for _ in range(100):
                    if not scenario.exists():
                        break
                    time.sleep(0.05)
            return ACTOR if is_review else self.upload.actor
        if path == confirmation.DEPT and is_review:
            return ACTOR["deptName"]
        if path in (invoice.UPLOAD, fabric.UPLOAD_PATH):
            self.record(account, "invoice-file" if path == invoice.UPLOAD else "contract-file")
        if path == invoice.SAVE:
            packet = json.loads(kwargs["data"])
            assert packet["isOnlySave"] is True and packet["isFlow"] is False
            self.record(account, "draft-save" if is_review else "invoice-save")
        if path == confirmation.PATH:
            action = json.loads(kwargs["data"])["sqlCdtnList"][0]["targetId"]
            if is_review:
                self.record(account, {6086198: "draft-create", 6086414: "draft-after-save"}[action])
            else:
                self.record(account, "contract-confirm" if action == confirmation.ACTION else "invoice-after-save")
        if is_review:
            self.draft.fault = fault
            reply = self.draft.exchange(method, path, headers, **kwargs)
            if (fault == "paired invoices" and self.draft.created
                    and path == erp.REPORT_PATH and reply["reportId"] == erp.INVOICE):
                # A new selection after saving must resolve to the original PP.
                used = [dict(id=1000+i, fpno="0012345678901234567"+str(i),
                             BillNo=self.draft.head["BillNo"]) for i in (1, 2)]
                reply.update(dataCount=len(used), dataList=json.dumps({"rows": used}))
            if readback and path == invoice.LOAD and fault == "readback shifted payment":
                # Identical grand total and status, but no longer the original allocation.
                detail = reply["childData"][0]
                data = json.loads(detail["dataList"])
                for row in data["rows"]:
                    if str(row["DocumentID"]) in ("41", "42"):
                        pay, adjustment = ("4.99", "-0.01") if str(row["DocumentID"]) == "41" else ("5.00", "0.00")
                        row.update(tzamount=adjustment, PayAmount=pay, GoodsAmount=pay, kpamount=pay)
                detail["dataList"] = json.dumps(data)
            if readback and path == erp.REPORT_PATH and fault == "readback other bill":
                data = json.loads(reply["dataList"])
                data["rows"][0]["BillNo"] = "PP9900008"
                reply["dataList"] = json.dumps(data)
            if plan and path == erp.REPORT_PATH and reply["reportId"] == 6086359 and fault == "same total":
                data = json.loads(reply["dataList"])
                data["rows"][0]["TotalMoney"] = "30.00"
                reply["dataList"] = json.dumps(data)
            if path == erp.REPORT_PATH and reply["reportId"] == 6086934:
                if fault == "absent payable":
                    data = json.loads(reply["dataList"])
                    data["rows"].pop()
                    reply.update(dataCount=len(data["rows"]), dataList=json.dumps(data))
                if fault == "changed payable":
                    data = json.loads(reply["dataList"])
                    data["rows"][0]["kpamount"] = "99.00"
                    reply["dataList"] = json.dumps(data)
                if fault in ("filtered statuses", "filtered claimed", "multiple differences"):
                    data = json.loads(reply["dataList"])
                    for index, r in enumerate(data["rows"]):
                        r.pop("DZType")
                        r["xzzt"] = "" if index else None
                    if fault == "filtered claimed":
                        data["rows"][0]["BillNo"] = "PP9900022"
                    if fault == "multiple differences":
                        data["rows"][0].update(kpamount="99.00", fpNo="SYN-DO-NOT-RETURN")
                    reply["dataList"] = json.dumps(data)
                if fault == "already claimed":
                    data = json.loads(reply["dataList"])
                    data["rows"][0]["BillNo"] = "PP9900022"
                    reply["dataList"] = json.dumps(data)
                if fault == "no grant":
                    reply["roleList"] = []
            return reply
        self.upload.fault = fault
        return self.upload.exchange(method, path, headers, **kwargs)


def examples(dest):
    # Original synthetic generators only. The fixture never reads or copies a
    # real invoice, contract, credential, workbook or customer data.
    import pymupdf
    from test_service import sample_invoice, source
    from test_review_invoices import vat
    from test_invoice_plan import sheet, row

    with pymupdf.open(stream=sample_invoice(), filetype="pdf") as doc:
        doc[0].insert_text((448, 68), "2026年11月18日", fontname="china-s", fontsize=8)
        doc.save(dest / "invoice.pdf")
    (dest / "contract.pdf").write_bytes(source(["M2600102"]))
    (dest / "mixed-contracts.pdf").write_bytes(source(["M2600103", "F26000012", "M2600104"]))
    (dest / "split.pdf").write_bytes(source(["M2600011", "F26000012"]))
    # The payment form permits exactly the engine's configured buyer. Use its
    # public template value in the synthetic PDF, keeping all validation intact.
    from billing_remote import COMPANY
    with pymupdf.open(stream=vat("00123456789012345678"), filetype="pdf") as doc:
        page = doc[0]
        page.add_redact_annot(page.search_for("Buyer")[0])
        page.apply_redactions()
        page.insert_text((57, 96), COMPANY, fontname="china-s", fontsize=8)
        doc.save(dest / "review.pdf")
    # Two synthetic single-line VAT documents, separately uploaded and also
    # bundled to exercise deterministic extraction of an individual page.
    with pymupdf.open() as pair:
        for suffix, total, remove_y in [("1", "10.00", 188), ("2", "20.00", 170)]:
            with pymupdf.open(stream=vat("0012345678901234567" + suffix, total=total), filetype="pdf") as doc:
                page = doc[0]
                page.add_redact_annot(page.search_for("Buyer")[0])
                page.add_redact_annot(pymupdf.Rect(5, remove_y - 10, 590, remove_y + 4))
                page.apply_redactions()
                page.insert_text((57, 96), COMPANY, fontname="china-s", fontsize=8)
                doc.save(dest / ("linked-" + suffix + ".pdf"))
                pair.insert_pdf(doc)
        pair.save(dest / "linked.pdf")
    (dest / "plan.xlsx").write_bytes(sheet(row()))
    # The first declaration item combines two synthetic ERP keys. This exercises
    # allocation back to individual source rows before the single PP is built.
    items = [
        row(key, supplier="Vendor", declaration="A1", item="2" if key == 43 else "1",
            contract="F0000011", name="Fabric", unit="kg", declared="25.004999" if key == 42 else "25",
            quantity=str(qty), invoice_quantity=str(qty), amount=str(qty * 5), base=str(qty * 5))
        for key, qty in ((41, 1), (42, 1), (43, 4))
    ]
    (dest / "plan-draft.xlsx").write_bytes(sheet(*items))
    items[-1].update(declaration="样衣", item="", quantity="", declared="")
    (dest / "plan-mixed.xlsx").write_bytes(sheet(*items))


if __name__ == "__main__":
    sys.path[:0] = [str(Path.cwd()), str(Path.cwd() / "tests")]
    examples(Path(sys.argv[1]))
