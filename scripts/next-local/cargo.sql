-- Independent manual follow-up journal for the isolated local edition.
CREATE TABLE IF NOT EXISTS wo_cargo_lines (
 id uuid PRIMARY KEY, order_id uuid NOT NULL REFERENCES sales_orders(id),
 name text NOT NULL, variant text NOT NULL, supplier text NOT NULL, unit text NOT NULL,
 supply text NOT NULL CHECK (supply IN ('自购','客供','厂供')),
 demand numeric(18,4) NOT NULL CHECK (demand>0), inbound numeric(18,4) CHECK (inbound>=0),
 version int NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS wo_cargo_shipments (
 id uuid PRIMARY KEY, invoice text NOT NULL UNIQUE, mode text NOT NULL, departed date NOT NULL,
 eta date CHECK(eta>=departed), note text NOT NULL, version int NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS wo_cargo_allocations (
 shipment uuid NOT NULL REFERENCES wo_cargo_shipments(id), line uuid NOT NULL REFERENCES wo_cargo_lines(id),
 amount numeric(18,4) NOT NULL CHECK (amount>0), arrived date, PRIMARY KEY(shipment,line)
);
CREATE TABLE IF NOT EXISTS wo_cargo_history (
 seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, request_id uuid UNIQUE NOT NULL, actor bigint NOT NULL REFERENCES app_users(id),
 item_id uuid NOT NULL, command jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);

-- v3. Unit and supplier are fixed by the referenced demand, never guessed
-- from a style number. A document may cover multiple distinct demand lines.
CREATE TABLE IF NOT EXISTS wo_cargo_documents (
 id uuid PRIMARY KEY, line uuid NOT NULL REFERENCES wo_cargo_lines(id),
 kind text NOT NULL CHECK (kind IN ('purchase','receive','issue')),
 reference text NOT NULL CHECK (length(trim(reference)) BETWEEN 1 AND 180),
 happened date NOT NULL, amount numeric(18,4) NOT NULL CHECK (amount>0),
 expected date CHECK (expected IS NULL OR (kind='purchase' AND expected>=happened)),
 note text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 initial_unknown boolean NOT NULL DEFAULT false,
 voided_at timestamptz, void_reason text,
 UNIQUE(id,line)
);
CREATE UNIQUE INDEX IF NOT EXISTS wo_cargo_document_active
 ON wo_cargo_documents(line,kind,reference) WHERE voided_at IS NULL;
CREATE TABLE IF NOT EXISTS wo_cargo_issue_links (
 shipment uuid NOT NULL, line uuid NOT NULL, document uuid NOT NULL,
 PRIMARY KEY(shipment,line),
 FOREIGN KEY(shipment,line) REFERENCES wo_cargo_allocations(shipment,line),
 FOREIGN KEY(document,line) REFERENCES wo_cargo_documents(id,line)
);
-- A separately issued unit is charged once, on issue. Direct shipments
-- reserve stock before departure and become outbound on the departure day.
CREATE OR REPLACE VIEW wo_cargo_balance_v3 AS
SELECT l.*, l.demand-l.inbound AS gap,
 d.purchased, l.demand-d.purchased AS purchase_gap,
 d.issued+a.direct AS outbound, a.shipped, a.reserved, a.sent, a.arrived,
 d.issued-a.linked AS staged,
 l.inbound-d.issued-a.direct AS stock,
 d.issued+a.unlinked AS committed,
 l.inbound-d.issued-a.unlinked AS available
FROM wo_cargo_lines l
CROSS JOIN LATERAL (
 SELECT sum(amount) FILTER(WHERE kind='purchase') AS purchased,
 coalesce(sum(amount) FILTER(WHERE kind='issue'),0) AS issued
 FROM wo_cargo_documents WHERE line=l.id AND voided_at IS NULL
) d
CROSS JOIN LATERAL (
 SELECT coalesce(sum(amount),0) AS sent,
 sum(amount) FILTER(WHERE arrived IS NOT NULL) AS arrived,
 coalesce(sum(amount) FILTER(WHERE departed<=(now() at time zone 'Asia/Shanghai')::date),0) AS shipped,
 coalesce(sum(amount) FILTER(WHERE departed>(now() at time zone 'Asia/Shanghai')::date),0) AS reserved,
 coalesce(sum(amount) FILTER(WHERE document IS NULL AND departed<=(now() at time zone 'Asia/Shanghai')::date),0) AS direct,
 coalesce(sum(amount) FILTER(WHERE document IS NULL),0) AS unlinked,
 coalesce(sum(amount) FILTER(WHERE document IS NOT NULL),0) AS linked
 FROM wo_cargo_allocations x JOIN wo_cargo_shipments s ON s.id=x.shipment
 LEFT JOIN wo_cargo_issue_links USING(shipment,line) WHERE x.line=l.id
) a;

-- Next-only personal quote filing. Each action is its own audit record.
-- No updates to quote status, versions, orders, attachments or previous events.
CREATE TABLE IF NOT EXISTS wo_quote_archive_events (
  user_id bigint NOT NULL REFERENCES app_users(id),
  quote_id text NOT NULL REFERENCES quote_center_quotes(id),
  revision integer NOT NULL CHECK (revision > 0),
  archived boolean NOT NULL,
  quote_version integer NOT NULL CHECK (quote_version > 0),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (user_id, quote_id, revision)
);
