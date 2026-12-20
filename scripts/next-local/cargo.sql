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
