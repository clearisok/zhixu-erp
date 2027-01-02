"""Entirely synthetic, visibly marked test originals. Only the installed engine renders the result."""
import pymupdf as pdf
from billing_remote import COMPANY

SUPPLIER = "示例面料厂"
CONTRACTS = ("M0000001", "F00000002")
NUMBERS = ("00001234", "00000000000000005678")
INK = (.10, .19, .28)
FAINT = (.72, .78, .82)
BLUE = (.02, .35, .49)
RED = (.69, .21, .16)


def label(page, x, y, value, size=10, color=INK):
    page.insert_text((x, y), value, fontsize=size, color=color,
                     fontname="china-s" if not value.isascii() else "helv")


def sheet(page, title, marker):
    label(page, 46, 65, COMPANY, 13, BLUE)
    label(page, 46, 105, title, 22)
    label(page, 408, 65, marker, 10, BLUE)
    page.draw_line((46, 130), (548, 130), color=BLUE, width=1.5)
    page.draw_line((46, 765), (548, 765), color=FAINT)
    label(page, 46, 786, "合成验收样张    仅作排版与核对测试    无业务效力", 10, RED)


def table(page, top, widths, rows):
    x = 46
    for i, row in enumerate(rows):
        y = top + i * 32
        if not i:
            page.draw_rect((46, y, 548, y+32), color=None, fill=(.9, .94, .96))
        for left, text in zip(widths, row, strict=True):
            label(page, x+left+10, y+20, text, 10, INK if i else BLUE)
        page.draw_line((46, y+32), (548, y+32), color=FAINT, width=.5)


def form(pp, fault=""):
    with pdf.open() as doc:
        p = doc.new_page()
        # Extraction order mirrors the approved template's four label/value pairs.
        label(p, 46, 65, COMPANY, 13, BLUE)
        label(p, 46, 105, "面辅料货款申请单", 22)
        p.draw_line((46, 130), (548, 130), color=BLUE, width=1.5)
        for i, (name, value) in enumerate([("收款单位", SUPPLIER), ("联系人", "示例经办人"),
                                            ("付款单号", pp), ("付款金额", "60.00")]):
            x, y = 46 + (i % 2) * 272, 175 + (i // 2) * 38
            label(p, x, y, name, 11, BLUE)
            label(p, x+73, y, value, min(11, 290 / len(value)))
        label(p, 46, 280, "本次申请明细    人民币", 13, BLUE)
        table(p, 300, [0, 52, 168, 280, 392], [
            ("行号", "采购合同", "报关号 / 项", "开票金额", "本次付款"),
            ("01", CONTRACTS[0], "DEC-A / 1", "10.00", "9.50"),
            ("02", CONTRACTS[0], "DEC-A / 2", "20.00", "20.50"),
            ("03", CONTRACTS[1], "DEC-B / 1", "30.00", "30.00"),
            ("", "合计", "", "60.00", "60.00")])
        for x, role in ((46, "单位负责人"), (250, "财务复核"), (456, "经办人")):
            label(p, x, 570, role, 11)
        label(p, 46, 775, "合成验收样张    模拟打印源    不得用于实际付款", 11, RED)
        if fault == "other page":
            label(doc.new_page(), 46, 70, "付款单号 PP9999999")
        if fault == "other printed contract":
            label(p, 46, 620, "M9999999")
        if fault == "changed form":
            label(p, 46, 725, "新版次")
        return doc.tobytes(no_new_id=True, deflate=True)


def contract(code, version="A", *, large=False):
    with pdf.open() as doc:
        count = 2 if code.startswith("M") else 1
        for n in range(1, count+1):
            p = doc.new_page()
            sheet(p, "采购合同" if n == 1 else "采购合同 · 交付明细", f"TEST   /   {version}      {n} / {count}")
            label(p, 46, 168, "采购合同编号", 11, BLUE)
            label(p, 144, 168, code, 12)
            label(p, 46, 200, "供货方", 11, BLUE)
            label(p, 144, 200, SUPPLIER, 11)
            if n == 1:
                table(p, 258, [0, 176, 270, 366], [("品名", "数量", "单位", "含税金额"),
                      ("面料样品", "6", "m", "30.00")])
                label(p, 46, 390, "本页为模拟采购合同，仅供核对合同归属、页序和打印效果。", 11)
                label(p, 46, 446, "原件中所有页面均应保留，重复关联的附件仅收录一次。", 11)
            else:
                table(p, 258, [0, 176, 270, 366], [("批次", "数量", "单位", "含税金额"),
                      ("DEC-A / 1", "2", "m", "10.00"), ("DEC-A / 2", "4", "m", "20.00")])
                label(p, 46, 445, "本页为多页附件的末页，用于验证连续打印和印章保留。", 11)
            p.draw_circle((466, 650), 39, color=RED, width=1.2)
            label(p, 444, 654, "样张专用", 11, RED)
            if n == 2:
                p.add_stamp_annot((46, 622, 172, 660), stamp=pdf.STAMP_Draft)
        if large:
            # A valid uncompressed comment stream exercises continuation reads
            # without storing a large fixture or changing the printable content.
            ref = doc[0].get_contents()[0]
            comments = b"% synthetic multi-part transfer\n" * 72000
            doc.update_stream(ref, comments + doc.xref_stream(ref), compress=False)
        return doc.tobytes(no_new_id=True, deflate=not large)


def vat(number, values, version="A", wrong_qty=False):
    with pdf.open() as doc:
        p = doc.new_page(width=595, height=397)
        label(p, 15, 39, "合成样张", 12, RED)
        label(p, 213, 43, "增值税发票（测试）", 17, RED)
        label(p, 425, 40, "发票号码", 9, RED)
        label(p, 481, 40, number, 8)
        for y in (74, 126, 150, 259, 303, 351):
            p.draw_line((10, y), (585, y), color=FAINT, width=.65)
        label(p, 13, 89, "购买方", 8, RED)
        label(p, 57, 97, COMPANY, 9)
        label(p, 303, 89, "销售方", 8, RED)
        label(p, 340, 104, SUPPLIER, 9)
        for x, title in [(12, "项目"), (191, "单位"), (254, "数量"), (302, "单价"),
                         (404, "金额"), (551, "税额")]:
            label(p, x, 142, title, 9, RED)
        for i, value in enumerate(values):
            for x, text in [(12, "*样品*面料"), (562, "1.00"), (199, "m"), (406, f"{value-1}.00"),
                            (304, f"{(value-1)/(value//5):.6f}"), (265, str(value//5 + int(wrong_qty)))]:
                label(p, x, 170 + i * 18, text, 8)
        label(p, 12, 286, "价税合计", 10, RED)
        label(p, 440, 286, f"{sum(values)}.00", 10)
        label(p, 12, 331, "合成验收样张    仅用于核对排版    不得报销或抵扣", 10, RED)
        label(p, 498, 331, "SAMPLE  /  " + version, 8, BLUE)
        return doc.tobytes(no_new_id=True, deflate=True)
