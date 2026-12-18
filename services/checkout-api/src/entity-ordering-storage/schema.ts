import { entitySchemaSql } from "../persistence";
import { entityRealtimeSchemaSql } from "../realtime/repository";

/** Schema installation never selects the new writer or converts application data. */
export const entityOrderingSchemaSql = `${entitySchemaSql}
${entityRealtimeSchemaSql}
-- Empty installations still have a frozen-source relation for explicit import.
-- This does not initialize its singleton or select a snapshot writer.
CREATE TABLE IF NOT EXISTS individual_ordering_state (
  id integer PRIMARY KEY CHECK(id=1), snapshot jsonb NOT NULL,
  snapshot_version uuid NOT NULL DEFAULT gen_random_uuid(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS ordering_storage_control (
  id integer PRIMARY KEY CHECK(id=1),
  mode text NOT NULL CHECK(mode IN ('snapshot','converted','entities')),
  source_hash text,
  restored_hash text,
  writes_paused boolean NOT NULL DEFAULT false,
  rollback_open boolean NOT NULL DEFAULT false,
  counts jsonb NOT NULL DEFAULT '{}'::jsonb
);
-- Even ADD COLUMN IF NOT EXISTS takes ACCESS EXCLUSIVE until commit. Avoid it
-- on installed columns: every live entity read needs this control relation.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='ordering_storage_control'::regclass AND attname='writes_paused' AND NOT attisdropped) THEN
    ALTER TABLE ordering_storage_control ADD COLUMN IF NOT EXISTS writes_paused boolean NOT NULL DEFAULT false;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='ordering_storage_control'::regclass AND attname='rollback_open' AND NOT attisdropped) THEN
    ALTER TABLE ordering_storage_control ADD COLUMN IF NOT EXISTS rollback_open boolean NOT NULL DEFAULT false;
  END IF;
END $$;
INSERT INTO ordering_storage_control(id,mode) VALUES(1,'snapshot') ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS ordering_entity_write_receipts(id uuid PRIMARY KEY DEFAULT gen_random_uuid());
CREATE OR REPLACE FUNCTION fence_legacy_ordering_storage() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE storage_mode text; paused boolean;
BEGIN
  EXECUTE format('SELECT mode,writes_paused FROM %I.ordering_storage_control WHERE id=1',TG_TABLE_SCHEMA) INTO storage_mode,paused;
  IF storage_mode='entities' OR paused THEN
    RAISE EXCEPTION 'Il writer dello snapshot è disattivato.' USING ERRCODE='57P03';
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER ordering_storage_fence BEFORE INSERT OR UPDATE OR DELETE ON individual_ordering_state
  FOR EACH ROW EXECUTE FUNCTION fence_legacy_ordering_storage();
CREATE TABLE IF NOT EXISTS ordering_entity_note_retention (
  store_id text NOT NULL, order_id text NOT NULL, closed_at timestamp with time zone NOT NULL, purged_at timestamp with time zone,
  PRIMARY KEY(store_id,order_id)
);
CREATE TABLE IF NOT EXISTS ordering_entity_retention_clock (
  kind text NOT NULL, id text NOT NULL, stamp text NOT NULL,
  observed_at timestamptz NOT NULL DEFAULT clock_timestamp(), PRIMARY KEY(kind,id)
);
CREATE TABLE IF NOT EXISTS order_note_holds (
  store_id text NOT NULL, order_id text NOT NULL, held_at timestamp with time zone NOT NULL,
  PRIMARY KEY(store_id,order_id)
);
CREATE TABLE IF NOT EXISTS ordering_entity_order_index (
  id text PRIMARY KEY, store_id text NOT NULL, customer_id text NOT NULL,
  status text NOT NULL, payment text NOT NULL, slot_id text, slot_starts_at text,
  created_at text, group_id text, submitted_at text, is_group boolean NOT NULL DEFAULT false,
  needs_work boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS ordering_entity_orders_store ON ordering_entity_order_index(store_id,id);
CREATE INDEX IF NOT EXISTS ordering_entity_orders_customer ON ordering_entity_order_index(customer_id,store_id,id);
CREATE INDEX IF NOT EXISTS ordering_entity_orders_status ON ordering_entity_order_index(store_id,status,id);
CREATE TABLE IF NOT EXISTS ordering_entity_group_index (
  id text PRIMARY KEY, store_id text NOT NULL, host_id text, status text NOT NULL, order_id text,
  visible boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS ordering_entity_groups_store ON ordering_entity_group_index(store_id,status,id);
CREATE INDEX IF NOT EXISTS ordering_entity_groups_order ON ordering_entity_group_index(order_id,id);
CREATE TABLE IF NOT EXISTS ordering_entity_group_orders (
  group_id text NOT NULL, order_id text NOT NULL, PRIMARY KEY(group_id,order_id)
);
CREATE INDEX IF NOT EXISTS ordering_entity_groups_previous ON ordering_entity_group_orders(order_id,group_id);
CREATE TABLE IF NOT EXISTS ordering_entity_group_members (
  group_id text NOT NULL, store_id text NOT NULL, principal text NOT NULL, PRIMARY KEY(group_id,principal)
);
CREATE INDEX IF NOT EXISTS ordering_entity_group_principal ON ordering_entity_group_members(principal,store_id,group_id);
CREATE TABLE IF NOT EXISTS ordering_entity_group_creations (
  group_id text NOT NULL, store_id text NOT NULL, principal text NOT NULL, request_key text NOT NULL,
  PRIMARY KEY(group_id,principal)
);
CREATE INDEX IF NOT EXISTS ordering_entity_group_creation_key ON ordering_entity_group_creations(principal,store_id,request_key);
CREATE TABLE IF NOT EXISTS ordering_entity_provider_targets (
  provider_id text NOT NULL, kind text NOT NULL, entity_id text NOT NULL, related_id text NOT NULL DEFAULT '',
  PRIMARY KEY(provider_id,kind,entity_id,related_id)
);
CREATE TABLE IF NOT EXISTS ordering_entity_stock_reservations (
  owner_id text NOT NULL, owner_kind text NOT NULL, store_id text NOT NULL, ingredient_id text NOT NULL,
  quantity numeric NOT NULL CHECK(quantity>=0), order_id text, group_id text,
  PRIMARY KEY(owner_kind,owner_id,ingredient_id)
);
CREATE INDEX IF NOT EXISTS ordering_entity_reservations_stock ON ordering_entity_stock_reservations(store_id,ingredient_id);
CREATE INDEX IF NOT EXISTS ordering_entity_reservations_order ON ordering_entity_stock_reservations(order_id);
CREATE INDEX IF NOT EXISTS ordering_entity_reservations_group ON ordering_entity_stock_reservations(group_id);
CREATE TABLE IF NOT EXISTS ordering_entity_stock_totals (
  store_id text NOT NULL, ingredient_id text NOT NULL, quantity numeric NOT NULL CHECK(quantity>=0),
  PRIMARY KEY(store_id,ingredient_id)
);
DO $measures$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='ordering_entity_stock_reservations'::regclass
             AND attname='quantity' AND atttypid='bigint'::regtype) THEN
    ALTER TABLE ordering_entity_stock_reservations ALTER COLUMN quantity TYPE numeric;
    ALTER TABLE ordering_entity_stock_totals ALTER COLUMN quantity TYPE numeric;
  END IF;
END $measures$;
CREATE TABLE IF NOT EXISTS ordering_entity_slot_occupations (
  order_id text PRIMARY KEY, store_id text NOT NULL, slot_id text NOT NULL, starts_at text, active boolean NOT NULL
);
CREATE INDEX IF NOT EXISTS ordering_entity_slot_orders ON ordering_entity_slot_occupations(store_id,slot_id);
CREATE TABLE IF NOT EXISTS ordering_entity_slot_totals (
  store_id text NOT NULL, slot_id text NOT NULL, starts_at text, occupied integer NOT NULL CHECK(occupied>=0), active integer NOT NULL CHECK(active>=0 AND active<=occupied),
  PRIMARY KEY(store_id,slot_id)
);
CREATE TABLE IF NOT EXISTS ordering_entity_coupon_uses (
  order_id text NOT NULL, coupon_id text NOT NULL, store_id text NOT NULL, customer_id text NOT NULL,
  state text NOT NULL CHECK(state IN ('reserved','consumed')),
  PRIMARY KEY(order_id,coupon_id)
);
CREATE INDEX IF NOT EXISTS ordering_entity_coupon_orders ON ordering_entity_coupon_uses(store_id,coupon_id,customer_id);
CREATE TABLE IF NOT EXISTS ordering_entity_coupon_totals (
  store_id text NOT NULL, coupon_id text NOT NULL, customer_id text NOT NULL,
  reserved integer NOT NULL CHECK(reserved>=0), consumed integer NOT NULL CHECK(consumed>=0),
  PRIMARY KEY(store_id,coupon_id,customer_id)
);
CREATE TABLE IF NOT EXISTS ordering_entity_wallet_totals (
  store_id text NOT NULL, customer_id text NOT NULL, balance_points bigint NOT NULL, held_points bigint NOT NULL CHECK(held_points>=0),
  PRIMARY KEY(store_id,customer_id)
);
CREATE INDEX IF NOT EXISTS ordering_entity_records_email ON ordering_entity_records(namespace,lower(document->'value'->>'email'),store_id,id);
CREATE INDEX IF NOT EXISTS ordering_entity_records_actor ON ordering_entity_records(namespace,(document->'value'->>'actorId'),group_id,id);
CREATE INDEX IF NOT EXISTS ordering_entity_records_capability ON ordering_entity_records(namespace,(document->'value'->>'capabilityHash'),group_id,id);
CREATE INDEX IF NOT EXISTS ordering_entity_records_session ON ordering_entity_records(namespace,(document->'value'->>'sessionId'),id);
CREATE INDEX IF NOT EXISTS ordering_entity_records_endpoint ON ordering_entity_records(namespace,(document->'value'->'subscription'->>'endpoint'),id);
CREATE INDEX IF NOT EXISTS ordering_entity_records_subdomain ON ordering_entity_records(namespace,(document->'value'->>'orderingSubdomain'),id);
CREATE UNIQUE INDEX IF NOT EXISTS ordering_entity_store_subdomain ON ordering_entity_records((document->'value'->>'orderingSubdomain'))
  WHERE namespace='ordering-stores' AND document->'value'->>'orderingSubdomain' IS NOT NULL;
CREATE TABLE IF NOT EXISTS ordering_entity_queues (
  kind text NOT NULL, id text NOT NULL, head_id text, next_position bigint NOT NULL DEFAULT 1,
  membership_generation bigint NOT NULL DEFAULT 0, PRIMARY KEY(kind,id)
);
CREATE TABLE IF NOT EXISTS ordering_entity_email_index (
  id text PRIMARY KEY, order_id text NOT NULL, recipient_hash text NOT NULL, store_id text NOT NULL,
  status text NOT NULL, position bigint NOT NULL
);
CREATE INDEX IF NOT EXISTS ordering_entity_email_queue ON ordering_entity_email_index(order_id,recipient_hash,status,position,id);
CREATE INDEX IF NOT EXISTS ordering_entity_email_pending ON ordering_entity_email_index(order_id,recipient_hash,position,id) WHERE status<>'sent';
CREATE TABLE IF NOT EXISTS ordering_entity_email_store_sequence (
  store_id text PRIMARY KEY, next_sequence bigint NOT NULL CHECK(next_sequence>=1)
);
CREATE TABLE IF NOT EXISTS ordering_entity_push_index (
  id text PRIMARY KEY, subscription_id text NOT NULL, order_id text NOT NULL, status text NOT NULL,
  created_at text NOT NULL, position bigint NOT NULL CHECK(position>=1)
);
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='ordering_entity_push_index'::regclass AND attname='position' AND NOT attisdropped) THEN
    ALTER TABLE ordering_entity_push_index ADD COLUMN IF NOT EXISTS position bigint NOT NULL DEFAULT 1;
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS ordering_entity_push_position_queue ON ordering_entity_push_index(subscription_id,status,position,id);
CREATE TABLE IF NOT EXISTS ordering_entity_subscription_index (
  id text PRIMARY KEY, endpoint_hash text NOT NULL, session_id text NOT NULL, customer_id text NOT NULL,
  store_id text NOT NULL, origin text NOT NULL, active boolean NOT NULL
);
CREATE INDEX IF NOT EXISTS ordering_entity_subscription_endpoint ON ordering_entity_subscription_index(endpoint_hash,id);
CREATE INDEX IF NOT EXISTS ordering_entity_subscription_session ON ordering_entity_subscription_index(session_id,id);
`;
