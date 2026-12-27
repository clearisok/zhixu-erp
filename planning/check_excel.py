"""Independent XLSX audit for the local planning report. Requires only Python 3."""
import argparse
from collections import Counter
from decimal import Decimal
from io import BytesIO
import json
import re
import sys
from xml.etree import ElementTree as ET
from zipfile import ZipFile

NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
SHEETS = ["生产物料齐套汇总", "每日生产及物料消耗", "缺料明细", "出运建议", "情景模拟对比", "异常与待核"]


def check(condition, message):
    if not condition:
        raise ValueError(message)


def read_rows(archive, index):
    # ExcelJS streaming export stores literals in cells. Do not run formulas.
    titles = {}
    frozen = filtered = False
    with archive.open(f"xl/worksheets/sheet{index}.xml") as stream:
        for _, node in ET.iterparse(stream):
            if node.tag == NS + "pane":
                frozen = node.get("state") == "frozen" and node.get("ySplit") == "1" and bool(node.get("xSplit"))
            elif node.tag == NS + "autoFilter":
                filtered = node.get("ref") == f"A1:{last}{number}"
            elif node.tag == NS + "row":
                number = int(node.get("r"))
                values = {}
                for cell in node.findall(NS + "c"):
                    col = re.match(r"[A-Z]+", cell.get("r"))[0]
                    check(cell.find(NS + "f") is None, f"不应包含可执行公式 {cell.get('r')}")
                    value = cell.findtext(NS + "v")
                    if value is None:
                        continue
                    if cell.get("t", "n") == "n":
                        value = Decimal(value)
                    if number == 1:
                        titles[col] = value
                        last = col
                    else:
                        values[titles[col]] = value
                node.clear()
                if number > 1:
                    yield values
    check(frozen and filtered and len(set(titles.values())) == len(titles), f"表 {index} 冻结、筛选范围或表头异常")


def sample_checks(summary, days, gaps, advice, warnings):
    check(summary["A1"]["订单数量"] == 1800 and summary["A1"]["颜色"] == "黑色", "黑色订单")
    fabric = sorted((r for r in days if r.get("物料编号") == "F01"), key=lambda r: r["日期"])
    zipper = sorted((r for r in days if r.get("物料编号") == "Z01"), key=lambda r: r["日期"])
    check(len(fabric) == len(zipper) == 2, "A1 两日面料和拉链")
    first, second = fabric
    check(first["日期"] + 1 == second["日期"] and first["日期"] == summary["A1"]["首次缺料日期"], "缺料日期")
    check(first["计划生产数量"] == 1000 and second["计划生产数量"] == 800, "A1 排单")
    check(first["单耗"] == Decimal("1.2") and first["工厂可用期初"] == 1320, "首日面料")
    check(first["可执行数量"] == zipper[0]["当日消耗"] == 900 and zipper[0]["缺口"] == 100, "首日拉链")
    check(first["当日消耗"] == 1080 and first["剩余数量"] == 240, "首日消耗和余量")
    check(second["新增到厂"] == 840 and zipper[1]["新增到厂"] == 900, "次日到货")
    check(second["物料支持件数"] == 900 and second["产能上限"] == second["可执行数量"] == 800, "补产受产能限制")
    check(summary["A1"]["可生产数量"] == 1700, "A1 实际可执行合计")
    check(any(r["订单"] == "A1" and r["影响成衣数量"] == 100 for r in gaps), "缺料受影响件数")
    check(summary["C1"]["可生产数量"] == 3000 and summary["C1"]["可包装数量"] == 0, "车缝与包装分开")
    check(sum(r["预约数量"] for r in advice if r["订单"] == "C1") == 3000, "预约未出运")
    check(sorted((r["建议出运数量"], r["运输方式"]) for r in advice if r["订单"] == "F1")
          == [(2000, "空运"), (3000, "陆运"), (5000, "海运")], "运输分批")
    check(summary["G1"]["可生产数量"] == "待核" and any("单位冲突" in r["异常原因"] for r in warnings),
          "不同单位不自动换算")


def audit(source, sample):
    with ZipFile(source) as archive:
        names = [e.get("name") for e in ET.fromstring(archive.read("xl/workbook.xml")).iter(NS + "sheet")]
        check(names == SHEETS, "六张工作表名称或顺序有误")
        summary = {r["订单"]: r for r in read_rows(archive, 1)}
        planned, executed = Counter(), Counter()
        rows, arrivals, days = 0, set(), []
        for r in read_rows(archive, 2):
            rows += 1
            if sample and r.get("订单") == "A1":
                days.append(r)
            check(isinstance(r["日期"], Decimal), "日期必须是 Excel 日期值")
            if "新增到厂" in r:
                entry = r["物料编号"], r["日期"]
                check(entry not in arrivals, "同一库存池的当日到货重复")
                arrivals.add(entry)
            if "计划生产数量" in r:
                planned[r["订单"]] += r["计划生产数量"]
                if isinstance(r["可执行数量"], Decimal):
                    executed[r["订单"]] += r["可执行数量"]
                    check(r["可执行数量"] <= min(r["物料支持件数"], r["产能上限"]), "生产超出能力")
            if isinstance(r.get("当日消耗"), Decimal):
                check(0 <= r["当日消耗"] <= r["分配前可用"], "超额分配")
                check(abs(r["分配前可用"] - r["当日消耗"] - r["剩余数量"]) <= Decimal("0.00000001"),
                      "库存余量不守恒")
        for oid, row in summary.items():
            check(row["排单数量"] == planned[oid], f"{oid} 排单合计不符")
            if isinstance(row["可生产数量"], Decimal):
                check(row["可生产数量"] == executed[oid], f"{oid} 可生产合计不符")
        gaps, advice, comparisons, warnings = (list(read_rows(archive, i)) for i in range(3, 7))
        for r in advice:
            check(("建议出运数量" in r) == (r["状态"] == "建议"), "预约或待补量重复建议")
            if r["状态"] == "建议":
                check(0 < r["建议出运数量"] <= r["国内可发数量"], "建议超出可发")
        check(comparisons[0]["异常数"] == len(warnings), "异常数量不符")
        if sample:
            sample_checks(summary, days, gaps, advice, warnings)
        return dict(sheets=6, orders=len(summary), rows=rows, gaps=len(gaps), advice=len(advice),
                    scenarios=len(comparisons), warnings=len(warnings), sample=sample)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("workbook", help="XLSX 文件路径，- 表示标准输入")
    parser.add_argument("--sample", action="store_true", help="额外核对 KH-SIM-01 原始示例")
    args = parser.parse_args()
    source = BytesIO(sys.stdin.buffer.read()) if args.workbook == "-" else args.workbook
    print(json.dumps(audit(source, args.sample)))
