"""Synthetic upstream for the normal intranet reader. No live ERP endpoints or credentials."""
import json
import time
from urllib.error import HTTPError

import billing_remote as bill
import confirmation
import erp
import invoice
from test_batch import ERP
from test_api import envelope
from payment_documents import CONTRACTS, NUMBERS, SUPPLIER, contract, form, vat


DIRECTORY = "/dfc/uploadFiles/user/2027/1/2/"
EXPORT = "export/00000000-0000-0000-0000-000000000000/柬凯付款单.pdf"
TEMPLATE = "anok.openReport('柬凯付款单.rpx',{excel:true,pdf:true})"


class SyntheticPayment:
    def __init__(self, upstream):
        self.erp = upstream
        self.pp = self.fault = ""
        self.forms = ERP()
        self.actor = self.forms.actor.copy()
        self.detail_reads = 0

    def prepare(self, pp):
        self.pp = pp
        scenario = self.erp.root / "offline-scenario"
        fault = scenario.read_text().strip() if scenario.exists() else {
            "PP0000002": "missing", "PP0000003": "corrupt", "PP0000004": "denied",
        }.get(pp, "")
        self.fault = fault
        self.head = dict(BillNo=pp, id=7, TotalMoney="60.00", CurrencyName="RMB",
                         Status="草拟" if fault == "draft" else "生效", wfIsFinish=True,
                         CompanyName=bill.COMPANY, SupplierShortName=SUPPLIER)
        self.details, self.vat = [], []
        for i, (declaration, item, doc, paid, amount) in enumerate((
            ("DEC-A", 1, 0, "9.50", 10), ("DEC-A", 2, 0, "20.50", 20), ("DEC-B", 1, 1, "30.00", 30),
        )):
            common = dict(SupplierName=SUPPLIER, InvoiceNo=declaration, itemno=item, BGName="面料", bgQtyUnit="m",
                          kpNum=amount//5, BillNo=pp)
            self.details.append(dict(common, id=101+i, MainID=7, PayAmount=paid, kpamount=str(amount),
                                     PurContractID=71+doc, PurContractNo=CONTRACTS[doc]))
            self.vat.append(dict(common, id=31+i, InvoiceDate="2027-01-02", CompanyName=bill.COMPANY,
                                 fpno=NUMBERS[doc], AttachmentStatus="已上传", KPAmount=str(amount)))
            self.forms.numbers[str(31+i)] = NUMBERS[doc]
            self.forms.invoicefiles[str(31+i)] = DIRECTORY + f"vat-{doc}.pdf"
        self.forms.invoice_rows = self.vat
        self.forms.fault = ""
        if fault == "missing":
            self.vat[0]["fpno"] = ""
            self.forms.invoicefiles["32"] = ""
            self.vat[2]["AttachmentStatus"] = "未上传"
        if fault == "swapped":
            self.forms.invoicefiles["33"] = DIRECTORY + "vat-0.pdf"
        if fault == "version":
            self.forms.invoicefiles["32"] = DIRECTORY + "copy.pdf"
        if fault == "no number":
            self.vat[0]["fpno"] = ""
        if fault == "mixed":
            self.vat[1]["BillNo"] = pp+"9"
        if fault == "wrong parent":
            self.details[0]["MainID"] = 8
        if fault == "bad allocation":
            self.vat[0]["KPAmount"], self.vat[1]["KPAmount"] = "9.50", "20.50"
        if fault == "ambiguous":
            self.details[1]["itemno"] = self.vat[1]["itemno"] = 1
            self.vat[1]["fpno"] = self.forms.numbers["32"] = NUMBERS[1]
        if fault == "foreign allocation":
            self.vat[1]["PurContractID"] = 72
        if fault == "wrong contract":
            self.details[2]["PurContractID"] = 71
        if fault == "bad payment":
            self.details[0]["PayAmount"] = ""
        if fault == "redistributed":
            self.details[0]["PayAmount"], self.details[1]["PayAmount"] = "10.00", "20.00"
        if fault == "lost link":
            self.details[1]["itemno"] = None
        if fault == "untrusted path":
            self.forms.invoicefiles["33"] = "https://example.invalid/other.pdf"
        if fault == "wrong number":
            self.forms.numbers["33"] = NUMBERS[0]
        if fault == "duplicate":
            self.vat.append(self.vat[0])

    def report(self, body):
        report, query = body["reportId"], body["sqlCdtn"]
        cond, = query["conditionList"]
        term = cond["compareValue"]
        assert cond["fieldName"] == "BillNo"
        meta = dict(reportId=report, systemId=int(bill.SYSTEM))
        if report in (bill.PAY_REPORT, erp.INVOICE):
            assert cond["compareType"] == "is"
            if report == bill.PAY_REPORT:
                self.prepare(term)
                self.erp.record(self.actor["userName"], "payment-exact")
                if self.fault == "denied" or self.actor["userName"] == "sample-two":
                    rows = []
                else:
                    rows = [self.head]
                meta.update(formId=bill.PAY_FORM)
                if self.fault == "fail":
                    raise OSError("simulation")
                if self.fault == "expired":
                    raise HTTPError("offline", 401, "offline", {}, None)
                if self.fault == "near":
                    rows = [dict(self.head, BillNo=term+"0")]
                if self.fault == "hold":
                    for _ in range(100):
                        if not (self.erp.root / "offline-scenario").exists():
                            break
                        time.sleep(.05)
            else:
                assert term == self.pp
                rows = self.vat
        else:
            assert report == erp.CONTRACT[term[0]] and term in CONTRACTS
            rows = [dict(id=71+CONTRACTS.index(term), BillNo=term, SupplierName=SUPPLIER,
                         CurrencyName="RMB", TotalMoney="30.00", Status="生效", filezt="已上传")]
        result = envelope(rows, reportId=report, reportObj=meta, **self.actor)
        if self.fault == "other user":
            result["userId"] = 6
        return result

    def exchange(self, method, path, headers, **kwargs):
        account = headers["Token"].removeprefix("test-")
        assert account in ("sample-one", "sample-two")
        body = json.loads(kwargs["data"]) if method == "POST" else kwargs.get("params", {})
        if method == "GET" and path == confirmation.PROFILE:
            self.actor["userName"] = account
            return self.actor
        assert account == self.actor["userName"]
        if method == "GET" and path == confirmation.DEPT:
            return self.actor["deptName"]
        if method == "POST" and path == erp.REPORT_PATH:
            return self.report(body)
        if method == "POST" and path == invoice.LOAD:
            if body["formId"] == str(bill.PAY_FORM):
                assert body["dataId"] == 7
                self.detail_reads += 1
                if self.fault == "unstable":
                    self.details[0]["revision"] = self.detail_reads
                child = envelope(self.details, formId=bill.PAY_DETAIL)
                if self.fault == "partial":
                    child["dataCount"] += 1
                buttons = [] if self.fault == "wrong template" else [dict(itemName=bill.TEMPLATE, linkTo=TEMPLATE)]
                return envelope([self.head], formId=bill.PAY_FORM, userId=5, childData=[child],
                                formObj=dict(formId=bill.PAY_FORM, systemId=int(bill.SYSTEM),
                                             formJson=json.dumps({"button": buttons})))
            assert body["formId"] == str(invoice.FORM)
            current = self.forms.form(body["dataId"])
            if self.fault in ("foreign form link", "foreign form pp"):
                data = json.loads(current["dataList"])
                if self.fault == "foreign form link":
                    data["rows"][0]["PurContractID"] = 99
                else:
                    data["rows"][0]["BillNo"] = self.pp+"9"
                current["dataList"] = json.dumps(data)
            return current
        if method == "GET" and path == erp.FILES_PATH:
            if body["entId"] == str(bill.PAY_FORM):
                assert body == dict(entType="2", entId=str(bill.PAY_FORM), keyValue="7")
                files = []
                if self.fault in ("direct copy", "direct conflict"):
                    files = [dict(body, systemId=bill.SYSTEM, id=456, fileName="alternate.pdf",
                                  filePath=DIRECTORY+"direct.pdf")]
                return dict(isOk=True, dataCount=len(files), fileInfoList=files)
            n = int(body["keyValue"])-71
            code = CONTRACTS[n]
            assert body == erp.fabric_binding(str(n+71), code[0])
            files = [dict(body, systemId=bill.SYSTEM, id=101+n, fileName=code+".pdf",
                          filePath=DIRECTORY + code+".pdf")]
            if self.fault == "missing" and n == 0:
                files = []
            if self.fault == "bad name":
                files[0]["fileName"] = "M9999999.pdf"
            if self.fault == "wrong size":
                files[0]["fileSize"] = 42
            if self.fault == "other file":
                files[0]["keyValue"] = "77"
            if self.fault == "conflicting scan" and n == 0:
                files.append(dict(files[0], id=445, filePath=DIRECTORY+"direct.pdf"))
            if self.fault == "duplicate scan" and n == 0:
                files.append(dict(files[0], id=444, filePath=DIRECTORY+code+"-copy.pdf"))
            return dict(isOk=True, dataCount=len(files), fileInfoList=files)
        if method == "GET" and path == bill.EXPORT:
            assert body["billNo"] == self.pp and body["userAccount"] == account
            self.erp.record(account, "payment-export")
            return f'var filename="{EXPORT}";'
        if method == "GET" and path == "/kaijinreport/" + EXPORT:
            return form(self.pp, self.fault)
        if method == "GET" and path.startswith("/kaijin" + DIRECTORY):
            name = path.removeprefix("/kaijin" + DIRECTORY)
            if name == "direct.pdf":
                return contract(CONTRACTS[0], "B" if self.fault in ("direct conflict", "conflicting scan") else "A")
            if name == "vat-0.pdf":
                return vat(NUMBERS[0], (10, 20), wrong_qty=self.fault == "wrong quantity")
            if name == "vat-1.pdf":
                if self.fault == "corrupt":
                    return b"%PDF-invalid"
                return vat(NUMBERS[1], (30,), "B" if self.fault == "replaced" else "A")
            if name == "copy.pdf":
                return vat(NUMBERS[0], (10, 20), "B")
            for code in CONTRACTS:
                if name in (code+".pdf", code+"-copy.pdf"):
                    if self.fault == "empty":
                        return b""
                    if self.fault == "foreign":
                        return contract("M9999999")
                    return contract(code, large=self.fault == "large" and code == CONTRACTS[0])
        self.erp.record(account, "unexpected")
        raise AssertionError("Not a payment read")
