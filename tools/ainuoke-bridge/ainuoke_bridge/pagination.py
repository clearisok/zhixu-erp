"""One versioned policy shared by the Node, Browser and Python readers.

Historical snapshots keep their actual size. Never splice a legacy prefix into
a target-size read. Row multiplicity is business evidence, not disposable noise.
"""
from collections import Counter
from pathlib import Path
import json

POLICY = json.loads(Path(__file__).with_name('pagination-policy.json').read_text(encoding='utf-8'))
PAGE_SIZE = POLICY['targetPageSize']
LEGACY_PAGE_SIZE = POLICY['legacyPageSize']


def pagination_version(size):
    if type(size) is not int:
        raise ValueError('pagination_size_unsupported')
    if size == PAGE_SIZE:
        return POLICY['version']
    if size == LEGACY_PAGE_SIZE:
        return 'ainuoke-pagination.v1'
    raise ValueError('pagination_size_unsupported')


def page_count(total, size=PAGE_SIZE):
    pagination_version(size)
    if type(total) is not int or total < 0:
        raise ValueError('pagination_total_invalid')
    return max(1, (total + size - 1) // size)


def page_rows(total, page, size=PAGE_SIZE):
    page_count(total, size)
    if type(page) is not int or page < 1:
        raise ValueError('pagination_page_invalid')
    return min(size, max(0, total - (page - 1) * size))


def row_multiset(rows):
    """Preserve every occurrence, including legitimate identical business rows."""
    return Counter(json.dumps(row, ensure_ascii=False, sort_keys=True, separators=(',', ':'), allow_nan=False)
                   for row in rows)


def same_pagination_generation(left, right):
    return pagination_version(left) == pagination_version(right)
