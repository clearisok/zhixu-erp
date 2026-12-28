import assert from 'node:assert/strict';
import type {Pool} from 'pg';
import {boundOrders} from '../ainuoke-source/service.js';

/** Only used with startDisposablePostgres. Keep existing orders and targets in
 * place while total historical links cross the full-cohort threshold. */
export async function fillPaymentHistory(pool: Pool) {
  const client = await pool.connect();
  try {
    const missing = 1001 - (await boundOrders(client)).length;
    assert(missing > 0);
    await client.query('BEGIN');
    await client.query(`WITH historical AS (
      SELECT ('00000000-0000-4000-8000-' || lpad(i::text,12,'0'))::uuid AS id,
             'SYN-ARCHIVE-' || i AS contract FROM generate_series(1,$1::int) i
    ), orders AS (
      INSERT INTO sales_orders(id,creation_source) SELECT id,'ainuoke' FROM historical RETURNING id
    ), links AS (
      INSERT INTO sales_order_source_links(sales_order_id,source_system,source_entity_type,external_id,sales_contract_no)
        SELECT id,'ainuoke','sales_contract',contract,contract FROM orders JOIN historical USING(id)
        RETURNING sales_order_id,external_id
    )
    INSERT INTO ainuoke_sales_order_contract_mirrors
      (sales_order_id,source_id,source_row_identity,sales_contract_no,inside_order_no,quantity,source_hash,fetched_at)
      SELECT sales_order_id,external_id,external_id,external_id,external_id,1,repeat('a',64),now() FROM links`, [missing]);
    // Affect only bulk fixture setup. All deferred checks still run at COMMIT.
    await client.query('SET LOCAL enable_nestloop = off');
    await client.query('ANALYZE sales_orders, sales_order_source_links, ainuoke_sales_order_contract_mirrors');
    await client.query('COMMIT');
    await assert.rejects(boundOrders(client), /source_order_limit/);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}
