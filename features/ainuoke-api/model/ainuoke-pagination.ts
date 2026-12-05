import policy from "../../../tools/ainuoke-bridge/ainuoke_bridge/pagination-policy.json" with { type: "json" };

/** Shared with Python. A target is not evidence that an upstream report supports it. */
export const AINUOKE_PAGINATION = Object.freeze(policy);
export const AINUOKE_PAGE_SIZE = policy.targetPageSize;
export const LEGACY_AINUOKE_PAGE_SIZE = policy.legacyPageSize;
export function paginationVersion(size: number): string {
  if (size === AINUOKE_PAGE_SIZE) return policy.version;
  if (size === LEGACY_AINUOKE_PAGE_SIZE) return "ainuoke-pagination.v1";
  throw new Error("pagination_size_unsupported");
}
export function reportPageCount(total: number, size = AINUOKE_PAGE_SIZE): number {
  paginationVersion(size);
  if (!Number.isSafeInteger(total) || total < 0) throw new Error("pagination_total_invalid");
  return Math.max(1, Math.ceil(total / size));
}
export function reportPageRows(total: number, page: number, size = AINUOKE_PAGE_SIZE): number {
  reportPageCount(total, size);
  if (!Number.isSafeInteger(page) || page < 1) throw new Error("pagination_page_invalid");
  return Math.min(size, Math.max(0, total - (page - 1) * size));
}
export function samePaginationGeneration(left: number, right: number): boolean {
  return paginationVersion(left) === paginationVersion(right);
}
