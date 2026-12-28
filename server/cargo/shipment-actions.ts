import type { PoolClient } from "pg";

export type ShipmentAction = {
  id: string;
  group_key: string;
  line_id: string;
  basis: string;
  action: "remove" | "restore";
  created_at: string;
};

export async function readShipmentActions(
  c: PoolClient,
): Promise<ShipmentAction[]> {
  // Replay by the database sequence, even if the wall clock changes.
  // Keep the operator, submission signature and captured line private.
  return (
    await c.query<ShipmentAction>(
      `SELECT a.id::text, group_key, line_id, basis, action,
              to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at
       FROM cargo_shipment_actions a ORDER BY a.id`,
    )
  ).rows;
}
