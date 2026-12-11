/** Operational authorization dimensions and explicitly confirmed menu intents. */
export const analyticsProposalSchemaSql = `
CREATE TABLE IF NOT EXISTS analytics_store_brands (
  store_id text NOT NULL,
  effective_from date NOT NULL,
  brand_id text,
  PRIMARY KEY (store_id, effective_from),
  CHECK (brand_id IS NULL OR length(brand_id) BETWEEN 1 AND 200)
);
CREATE TABLE IF NOT EXISTS analytics_price_proposals (
  id text PRIMARY KEY,
  store_id text NOT NULL,
  actor_id text NOT NULL,
  source_epoch uuid NOT NULL,
  menu_id text NOT NULL,
  product_id text NOT NULL,
  product_name text NOT NULL,
  path text[] NOT NULL,
  expected_cents integer NOT NULL CHECK (expected_cents >= 0),
  proposed_cents integer NOT NULL CHECK (proposed_cents > 0),
  reason text NOT NULL,
  source_observed_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  status text NOT NULL CHECK (status IN ('pending', 'applied', 'conflict')),
  resolved_at timestamptz,
  resolved_by text
);
CREATE UNIQUE INDEX IF NOT EXISTS analytics_price_proposals_pending_scenario
  ON analytics_price_proposals (store_id,source_epoch,menu_id,product_id,expected_cents,proposed_cents) WHERE status='pending';
CREATE INDEX IF NOT EXISTS analytics_price_proposals_by_store
  ON analytics_price_proposals (store_id, created_at DESC, id);
`;
