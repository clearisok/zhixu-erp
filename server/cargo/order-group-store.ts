import type { PoolClient } from "pg";
import { HttpError } from "../http/errors.js";

type Group = { id: string; name: string; ids: string[] };
export type PersonalGroups = { version: number; groups: Group[] };

export function conflict(): never {
  throw new HttpError(
    409,
    "order_group_changed",
    "订单或分组已变更，请刷新后重试",
  );
}

export function storeError(error: unknown): never {
  const code = (error as { code?: string }).code;
  if (code === "40001" || code === "40P01" || code === "23505") conflict();
  if (code === "42P01" || code === "42703" || code === "42501")
    throw new HttpError(503, "order_group_unavailable", "订单组暂不可用");
  throw error;
}

// Caller owns a repeatable-read transaction and authorization. This internal
// snapshot includes hidden links: always intersect it with current ownership
// before projecting to the user, counting orders or resolving material rows.
export async function readPersonalGroups(
  c: PoolClient,
  ownerId: string,
): Promise<PersonalGroups> {
  try {
    const head = await c.query<{ version: number }>(
      `SELECT COALESCE(max(version), 0) AS version
       FROM personal_order_group_revisions WHERE owner_id=$1`,
      [ownerId],
    );
    const result = await c.query<Group>(
      `SELECT g.id, g.name, ARRAY(
         SELECT m.sales_order_id FROM personal_order_group_members m
         WHERE m.owner_id=g.owner_id AND m.group_id=g.id ORDER BY m.sales_order_id
       ) AS ids
       FROM personal_order_groups g WHERE g.owner_id=$1 ORDER BY g.ordinal`,
      [ownerId],
    );
    return { version: head.rows[0].version, groups: result.rows };
  } catch (error) {
    storeError(error);
  }
}

// Both inputs contain visible members only. Write the set difference so that
// losing visibility never removes a stored association from a retained group.
export async function savePersonalGroups(
  c: PoolClient,
  ownerId: string,
  previous: PersonalGroups,
  groups: Group[],
) {
  const old = new Map(
    previous.groups.map((g, ordinal) => [g.id, { ...g, ordinal }]),
  );
  const added: [string, string][] = [];
  const removed: [string, string][] = [];
  const changes: Record<string, unknown>[] = [];
  groups.forEach(({ id, name, ids }, ordinal) => {
    const before = old.get(id);
    old.delete(id);
    const remaining = new Set(before?.ids);
    let count = 0;
    for (const order of ids) {
      if (!remaining.delete(order)) {
        added.push([id, order]);
        count++;
      }
    }
    for (const order of remaining) removed.push([id, order]);
    const renamed = !!before && before.name !== name;
    const moved = !!before && before.ordinal !== ordinal;
    if (!before || renamed || moved || count || remaining.size)
      changes.push({
        id,
        created: !before,
        renamed,
        moved,
        added: count,
        removed: remaining.size,
      });
  });
  for (const id of old.keys()) changes.push({ id, deleted: true });

  // The unique owner/version pair is the compare-and-swap, including the
  // first save. A racing transaction must fail before changing any links.
  const result = await c.query(
    `INSERT INTO personal_order_group_revisions(owner_id, version, changes)
     VALUES ($1, $2, $3::jsonb) ON CONFLICT (owner_id, version) DO NOTHING`,
    [ownerId, previous.version + 1, JSON.stringify(changes)],
  );
  if (result.rowCount !== 1) conflict();
  if (old.size)
    await c.query(
      "DELETE FROM personal_order_groups WHERE owner_id=$1 AND id=ANY($2::uuid[])",
      [ownerId, [...old.keys()]],
    );
  if (groups.length)
    await c.query(
      `INSERT INTO personal_order_groups AS g(owner_id, id, name, ordinal)
       SELECT $1, id, name, pos-1 FROM unnest($2::uuid[], $3::text[]) WITH ORDINALITY AS draft(id, name, pos)
       ON CONFLICT (owner_id, id) DO UPDATE SET name=EXCLUDED.name, ordinal=EXCLUDED.ordinal
       WHERE (g.name, g.ordinal) IS DISTINCT FROM (EXCLUDED.name, EXCLUDED.ordinal)`,
      [ownerId, groups.map((g) => g.id), groups.map((g) => g.name)],
    );
  if (removed.length)
    await c.query(
      `DELETE FROM personal_order_group_members m
       USING unnest($2::uuid[], $3::uuid[]) AS gone(group_id, order_id)
       WHERE m.owner_id=$1 AND m.group_id=gone.group_id AND m.sales_order_id=gone.order_id`,
      [ownerId, removed.map(([id]) => id), removed.map(([, order]) => order)],
    );
  if (added.length)
    await c.query(
      `INSERT INTO personal_order_group_members(owner_id, group_id, sales_order_id)
       SELECT $1, * FROM unnest($2::uuid[], $3::uuid[])`,
      [ownerId, added.map(([id]) => id), added.map(([, order]) => order)],
    );
}
