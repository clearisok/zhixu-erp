import unittest
from ainuoke_bridge.pagination import PAGE_SIZE, LEGACY_PAGE_SIZE, page_count, page_rows, row_multiset, same_pagination_generation


class PaginationPolicyTest(unittest.TestCase):
    def test_boundaries_and_out_of_range(self):
        for total in (0, 50, 51, 499, 500, 501, 1000, 1001):
            for size in (LEGACY_PAGE_SIZE, PAGE_SIZE):
                with self.subTest(total=total, size=size):
                    count = page_count(total, size)
                    self.assertEqual(sum(page_rows(total, p, size) for p in range(1, count + 1)), total)
                    self.assertEqual(page_rows(total, count + 1, size), 0)
                    self.assertEqual(count, max(1, (total + size - 1) // size))

    def test_legacy_prefix_cannot_resume_target_generation(self):
        self.assertFalse(same_pagination_generation(LEGACY_PAGE_SIZE, PAGE_SIZE))
        self.assertTrue(same_pagination_generation(PAGE_SIZE, PAGE_SIZE))
        for size in (True, 0, 100, 501):
            with self.assertRaises(ValueError): page_count(1, size)

    def test_multiset_ignores_order_and_keeps_multiplicity(self):
        a, b = {'id': 'a', 'qty': '1.00'}, {'id': 'b', 'qty': '1.00'}
        self.assertEqual(row_multiset([a, a, b]), row_multiset([b, a, a]))
        self.assertNotEqual(row_multiset([a, a, b]), row_multiset([a, b]))
        self.assertNotEqual(row_multiset([a, b]), row_multiset([a, {'id': 'c', 'qty': '1.00'}]))


if __name__ == '__main__': unittest.main()
