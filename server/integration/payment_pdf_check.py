"""Check the two PDFs saved by Chrome against the known synthetic page order."""
from pathlib import Path
import sys

import pymupdf


def pixels(page):
    return page.get_pixmap(matrix=pymupdf.Matrix(1.3, 1.3), alpha=False).digest


def check(path, height, labels, originals):
    assert Path(path).read_bytes().startswith(b"%PDF-")
    with pymupdf.open(path) as doc:
        assert not doc.is_repaired and not doc.needs_pass
        assert len(doc) == len(labels)
        assert doc.embfile_count() == originals
        for page, label in zip(doc, labels, strict=True):
            assert label in page.get_text(), label
            assert abs(page.rect.width - 210 * 72 / 25.4) < .01
            assert abs(page.rect.height - height * 72 / 25.4) < .01
        assert doc.get_toc()[0][1].startswith("PP00000001 ")
        if height == 148:
            assert pixels(doc[0]) == pixels(doc[1]) != pixels(doc[2]) == pixels(doc[3])
        else:
            assert "交付明细" in doc[2].get_text() and "样张专用" in doc[2].get_text()
            assert len(list(doc[2].annots(types=[pymupdf.PDF_ANNOT_STAMP]))) == 1
            assert all(text in doc[0].get_text() for text in ("PP00000001", "财务复核", "经办人"))
        for n in range(originals):
            with pymupdf.open(stream=doc.embfile_get(n), filetype="pdf") as embedded:
                assert not embedded.is_repaired and len(embedded)


if __name__ == "__main__":
    check(sys.argv[1], 297, ["面辅料货款申请单", "M0000001", "M0000001", "F00000002"], 3)
    check(sys.argv[2], 148, ["00001234"]*2 + ["00000000000000005678"]*2, 2)
