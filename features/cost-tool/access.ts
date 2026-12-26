import type { PermissionKey } from "../permissions/model/permissions.js";

// A whole style can span multiple factories. Only an explicit whole-style
// grant allows this view, even for users with quote or closing access.
export const costingPermissions = [
  "costing.calculate",
  "order.view",
  "commercial.labor.view",
] as const satisfies readonly PermissionKey[];
