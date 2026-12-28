import type { PoolClient } from 'pg';
import { SourceError } from './contract.js';
import { boundOrders, supportsSourceAttribution, type BoundSourceOrder } from './service.js';
import type { SyncJob } from './sync-queue.js';

type Target =
  | { kind: 'bound'; order: BoundSourceOrder }
  | { kind: 'unbound' }
  | { kind: 'conflict'; code: string };

const conflict = (code = 'source_binding_conflict'): Target => ({kind:'conflict', code});

// Caller holds the effective attribution guard and the source/job locks.
// Match either key first: an inner join on both would hide a broken binding
// and could turn a conflict into an instruction to create a new order.
export async function locateSyncTarget(c: PoolClient, job: SyncJob, fingerprint: string): Promise<Target> {
  const pair = [job.source_id, job.sales_contract_no];
  const entry = (await c.query(`SELECT e.sales_contract_no, p.account_fingerprint, p.enabled
    FROM ainuoke_catalog_entries e JOIN ainuoke_source_profiles p USING(source_key)
    WHERE e.source_key=$1 AND e.source_id=$2 FOR SHARE OF p,e`, [job.source_key,job.source_id])).rows[0];
  if (!entry || entry.sales_contract_no !== job.sales_contract_no) return conflict('catalog_identity_changed');
  if (!entry.enabled || entry.account_fingerprint !== fingerprint) return conflict('source_account_mismatch');

  const links = (await c.query(`SELECT id,sales_order_id,external_id,sales_contract_no
    FROM sales_order_source_links WHERE source_system='ainuoke' AND source_entity_type='sales_contract'
    AND (external_id=$1 OR (btrim(sales_contract_no)<>'' AND upper(btrim(sales_contract_no))=upper(btrim($2))))
    ORDER BY sales_order_id,id FOR SHARE`, pair)).rows;
  const mirrors = (await c.query(`SELECT sales_order_id,source_id,sales_contract_no
    FROM ainuoke_sales_order_contract_mirrors WHERE source_id=$1 OR sales_contract_no=$2
    ORDER BY sales_order_id FOR SHARE`, pair)).rows;
  if (!links.length && !mirrors.length) return {kind:'unbound'};
  const link = links[0], mirror = mirrors[0];
  if (links.length !== 1 || mirrors.length !== 1 || link.sales_order_id !== mirror.sales_order_id
      || link.external_id !== job.source_id || mirror.source_id !== job.source_id
      || link.sales_contract_no !== job.sales_contract_no || mirror.sales_contract_no !== job.sales_contract_no)
    return conflict();

  const effectiveId = await supportsSourceAttribution(c)
    ? (await c.query('SELECT effective_order_id FROM sales_order_effective_identities WHERE original_order_id=$1',
        [link.sales_order_id])).rows[0]?.effective_order_id
    : link.sales_order_id;
  if (!effectiveId) return conflict();
  try {
    // Re-expand ALL trusted links on this effective order, including other
    // original orders. Keep the existing duplicate and processing guards.
    const orders = await boundOrders(c,true,[effectiveId]);
    const order = orders[0];
    if (orders.length !== 1 || order.sourceLinkId !== link.id || order.sourceOwnerOrderId !== link.sales_order_id
        || order.salesContractNo !== job.sales_contract_no) return conflict();
    return {kind:'bound',order};
  } catch (error) {
    if (error instanceof SourceError && ['source_business_type_conflict','source_binding_conflict','source_order_limit'].includes(error.code))
      return conflict(error.code);
    throw error; // SQL failures must invalidate the transaction.
  }
}

export async function syncOrder(c: PoolClient, job: SyncJob, fingerprint: string) {
  const target = await locateSyncTarget(c,job,fingerprint);
  if (target.kind === 'conflict') throw new SourceError(target.code);
  return target.kind === 'bound' ? target.order : undefined;
}
