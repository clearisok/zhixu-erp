"""Closed, bidirectional mapping for the reviewed desk reader.

Only operation names and bounded business arguments cross the private link.
The intranet side constructs every path, header and filter from scratch.
"""
import json
import re

PROFILE = "/kaijin/common/common/getUserMainMsg"
DEPARTMENT = "/kaijin/system/dept/getDeptName"
REPORT = "/kaijin/report/report/getReportObjAndData"
FILES = "/kaijin/js/control/uploadfile/getPageFiles"
FORM = "/kaijin/form/form/getMCFormData3"
SYSTEM = "6080183"
FILTERS = {
    (6086029, "BillNo"): "contains", (6086023, "BillNo"): "contains",
    (6086970, "SupplierName"): "contains", (6086970, "BillNo"): "contains",
    (6086970, "fpno"): "contains", (6086934, "SupplierName"): "is",
    (6086359, "SupplierShortName"): "is", (6086359, "BillNo"): "contains",
}


def require(condition):
    if not condition:
        raise ValueError("edge_read_refused")


def build(op, args):
    require(type(args) is dict)
    if op == "profile":
        require(not args)
        return "GET", PROFILE, {"systemId": SYSTEM, "isDgn": "false"}
    if op == "department":
        require(set(args) == {"deptId"} and isinstance(args["deptId"], str)
                and re.fullmatch(r"[1-9][0-9]{0,18}", args["deptId"]))
        return "GET", DEPARTMENT, {"deptId": args["deptId"]}
    if op == "attachments":
        require(set(args) == {"form", "id"} and args["form"] in ("6087116", "6087102")
                and isinstance(args["id"], str) and re.fullmatch(r"[1-9][0-9]{0,19}", args["id"]))
        return "GET", FILES, {"entType": "2", "entId": args["form"], "keyValue": args["id"]}
    if op == "form":
        rid = args["id"]
        require(set(args) == {"form", "id"} and args["form"] in ("6087488", "6087824")
                and type(rid) is int and 0 < rid < 2**53)
        return "POST", FORM, dict(formId=args["form"], dataId=rid, searchId=args["form"], reportId=-1,
                                  sqlCdtn=dict(mKeyFieldValue=rid, keyFieldValue=rid), fieldName=None, flowDt=True)
    require(op == "report" and set(args) == {"report", "field", "terms", "page"})
    report, field, terms, page = (args[k] for k in ("report", "field", "terms", "page"))
    require(type(report) is int and type(field) is str and (report, field) in FILTERS
            and type(page) is int and 1 <= page <= 10 and type(terms) is list and 1 <= len(terms) <= 30
            and all(isinstance(term, str) and term == term.strip() and 1 <= len(term) <= 80
                    and not re.search(r"[\x00-\x1f\x7f]", term) for term in terms))
    if field == "fpno":
        require(all(re.fullmatch(r"(?:[0-9]{8}|[0-9]{20})", term) for term in terms))
    else:
        require(len(terms) == 1)
    if field == "BillNo" and report in (6086359, 6086970):
        require(re.fullmatch(r"PP[0-9]{7}", terms[0]))
    base = dict(conditionRelation="and", cuHaiType=0, dbTableName="", fieldName=field,
                compareType=FILTERS[report, field], dataType="varchar", dataTypeId=2, valueType=1,
                dealWithType=0, compareValue=terms[0])
    filters = [dict(base, flowName="[内层]")]
    filters.extend(dict(filters[0], conditionRelation="or", compareValue=term) for term in terms[1:])
    if report == 6086934:
        filters.extend([dict(base, fieldName="DZType", compareType="contains", compareValue="未对账"),
                        dict(base, fieldName="xzzt", compareType="is not", compareValue="已限制")])
    return "POST", REPORT, dict(reportId=report, sqlCdtn=dict(
        targetId=report, entId=report, currentPage=page, pageIndex=page, pageSize=100,
        targetType=1, conditionList=filters, sqlParamList=[], orderFieldList=[]),
        isFirstTime=True, isIniPage=False)


def describe(method, path, body):
    if path == PROFILE:
        op, args = "profile", {}
    elif path == DEPARTMENT:
        op, args = "department", dict(deptId=body["deptId"])
    elif path == FILES:
        op, args = "attachments", dict(form=body["entId"], id=body["keyValue"])
    elif path == FORM:
        op, args = "form", dict(form=body["formId"], id=body["dataId"])
    elif path == REPORT:
        q = body["sqlCdtn"]
        conditions = q["conditionList"]
        field = conditions[0]["fieldName"]
        op, args = "report", dict(report=body["reportId"], page=q["currentPage"], field=field,
                                  terms=[c["compareValue"] for c in conditions if c["fieldName"] == field])
    else:
        raise ValueError("edge_unknown_operation")
    require(json.dumps(build(op, args), sort_keys=True) == json.dumps((method, path, body), sort_keys=True))
    return op, args
