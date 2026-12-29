CREATE TABLE IF NOT EXISTS pizzaos_agent_reader (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  user_id text NOT NULL, email text NOT NULL
);
CREATE TABLE IF NOT EXISTS pizzaos_agent_reports (
  captured_at timestamptz PRIMARY KEY, content jsonb NOT NULL
);
CREATE TABLE IF NOT EXISTS pizzaos_agent_roadmap_versions (
  modified_at timestamptz PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS pizzaos_agent_publisher (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  user_id text NOT NULL, email text NOT NULL, digest text NOT NULL
);
DO $$ BEGIN
IF to_regclass('pizzaos_sentry_events') IS NULL THEN
CREATE TABLE pizzaos_sentry_events (
  revision integer PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT clock_timestamp(), content jsonb NOT NULL
);
INSERT INTO pizzaos_sentry_events(revision,content) VALUES (1,'{"mode":"automatic"}');
END IF;
END $$;

CREATE TABLE IF NOT EXISTS pizzaos_agent_execution (
  revision integer PRIMARY KEY, operation uuid UNIQUE NOT NULL, created_at timestamptz NOT NULL,
  content jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS pizzaos_agent_power (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  revision integer NOT NULL, plan jsonb NOT NULL, hold_date date, contact jsonb
);

CREATE TABLE IF NOT EXISTS pizzaos_agent_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  attempt uuid UNIQUE, started_at timestamptz, base_at timestamptz, base_content jsonb, result jsonb
);
CREATE UNIQUE INDEX IF NOT EXISTS pizzaos_agent_active ON pizzaos_agent_runs ((true)) WHERE result IS NULL;

-- Serialize DBA imports and grant changes with claim/finish, including direct SQL.
CREATE OR REPLACE FUNCTION serialize_agent_writes() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(62188814);
  RETURN NULL;
END $$;
CREATE OR REPLACE TRIGGER serialize_grant BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON pizzaos_agent_reader
  FOR EACH STATEMENT EXECUTE FUNCTION serialize_agent_writes();
CREATE OR REPLACE TRIGGER serialize_publisher BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON pizzaos_agent_publisher
  FOR EACH STATEMENT EXECUTE FUNCTION serialize_agent_writes();
CREATE OR REPLACE TRIGGER serialize_import BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON pizzaos_agent_reports
  FOR EACH STATEMENT EXECUTE FUNCTION serialize_agent_writes();

-- Durable pilot state. Existing POC tables retained for migration safety.
CREATE TABLE IF NOT EXISTS checkout_demand (
  store_id text NOT NULL, session_id uuid NOT NULL, expires_at timestamptz NOT NULL,
  day date NOT NULL, hour integer NOT NULL, service text NOT NULL, preference text,
  reason text NOT NULL, offered boolean NOT NULL, selection text, converted boolean NOT NULL, order_ref text,
  PRIMARY KEY(store_id,session_id)
);
CREATE INDEX IF NOT EXISTS checkout_demand_expiry ON checkout_demand(expires_at);
CREATE TABLE IF NOT EXISTS checkout_demand_daily (
  store_id text NOT NULL, day date NOT NULL, hour integer NOT NULL, service text NOT NULL,
  reason text NOT NULL, attempts integer NOT NULL, offers integer NOT NULL,
  conversions integer NOT NULL, alternatives integer NOT NULL, failed integer NOT NULL, pending integer NOT NULL,
  PRIMARY KEY(store_id,day,hour,service,reason)
);
-- Null distinguishes sessions collected before production quantities were available.
DO $load$
BEGIN
  IF NOT EXISTS (SELECT FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='checkout_demand' AND column_name='requested_load') THEN
    ALTER TABLE checkout_demand ADD COLUMN requested_load jsonb;
  END IF;
  IF NOT EXISTS (SELECT FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='checkout_demand_daily' AND column_name='requested_load') THEN
    ALTER TABLE checkout_demand_daily ADD COLUMN requested_load jsonb;
  END IF;
END
$load$;
CREATE TABLE IF NOT EXISTS checkout_route_usage (
  day date PRIMARY KEY, elements integer NOT NULL CHECK(elements>=0)
);
create table if not exists individual_ordering_state (
  id integer primary key check (id = 1), snapshot jsonb not null,
  updated_at timestamptz not null default now()
);
alter table individual_ordering_state
  add column if not exists snapshot_version uuid not null default gen_random_uuid();

-- Old writers still update snapshot directly, so the database owns the version.
create or replace function refresh_ordering_snapshot_version() returns trigger
language plpgsql as $$
begin
  new.snapshot_version := gen_random_uuid();
  return new;
end;
$$;
create or replace trigger ordering_snapshot_version
  before update of snapshot on individual_ordering_state
  for each row execute function refresh_ordering_snapshot_version();

-- Auth.js PostgreSQL adapter; identity persistence belongs to this service.
create table if not exists users (
  id serial primary key, name varchar(255), email varchar(255) unique,
  "emailVerified" timestamptz, image text
);
create unique index if not exists users_normalized_email on users (lower(email));
create table if not exists accounts (
  id serial primary key, "userId" integer not null references users(id) on delete cascade,
  type varchar(255) not null, provider varchar(255) not null,
  "providerAccountId" varchar(255) not null, refresh_token text, access_token text,
  expires_at bigint, id_token text, scope text, session_state text, token_type text,
  unique(provider, "providerAccountId")
);
create table if not exists sessions (
  id serial primary key, "userId" integer not null references users(id) on delete cascade,
  expires timestamptz not null, "sessionToken" varchar(255) not null unique
);
create table if not exists verification_token (
  identifier text not null, expires timestamptz not null, token text not null,
  primary key(identifier, token)
);
-- Start the inactivity clock conservatively for accounts without reliable history.
ALTER TABLE users ADD COLUMN IF NOT EXISTS adult_declared_at timestamptz;
ALTER TABLE users ADD COLUMN IF NOT EXISTS customer_registration_started boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS customer_document_evidence (
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  action text NOT NULL CHECK (action IN ('terms_accepted', 'privacy_read')),
  version text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY (user_id, action, version)
);
CREATE TABLE IF NOT EXISTS customer_retention (
  user_id integer PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  active_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  warning_id uuid, warned_at timestamptz, held boolean NOT NULL DEFAULT false
);
CREATE TABLE IF NOT EXISTS customer_privacy_requests (
  id uuid PRIMARY KEY, user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  store_id text, kind text NOT NULL CHECK (kind IN ('erase','assistance')),
  status text NOT NULL CHECK (status IN ('queued','waiting','review','done')),
  reason text, created_at timestamptz NOT NULL DEFAULT now(), checked_at timestamptz,
  aliases uuid[] NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS customer_privacy_owner ON customer_privacy_requests(user_id,store_id,status);
INSERT INTO customer_retention(user_id) SELECT id FROM users ON CONFLICT DO NOTHING;
CREATE OR REPLACE FUNCTION record_customer_activity() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  EXECUTE format('INSERT INTO %I.customer_retention(user_id) VALUES($1)
    ON CONFLICT(user_id) DO UPDATE SET active_at=clock_timestamp(),warning_id=NULL,warned_at=NULL',TG_TABLE_SCHEMA)
    USING CASE WHEN TG_TABLE_NAME='users' THEN NEW.id ELSE (to_jsonb(NEW)->>'userId')::integer END;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION record_customer_activity() FROM PUBLIC;
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_trigger WHERE tgrelid='users'::regclass AND tgname='retention_identity') THEN
    CREATE TRIGGER retention_identity AFTER INSERT OR UPDATE OF email ON users
      FOR EACH ROW EXECUTE FUNCTION record_customer_activity();
  END IF;
  IF NOT EXISTS (SELECT FROM pg_trigger WHERE tgrelid='sessions'::regclass AND tgname='retention_activity') THEN
    CREATE TRIGGER retention_activity AFTER INSERT OR UPDATE OF expires ON sessions
      FOR EACH ROW EXECUTE FUNCTION record_customer_activity();
  END IF;
END $$;

create table if not exists checkout_orders (
  id text primary key, customer_id text not null, status text not null,
  total_cents integer not null, currency text not null default 'EUR', payload jsonb not null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists payment_attempts (
  id text primary key, order_id text not null references checkout_orders(id),
  idempotency_key text not null, provider text not null, provider_intent_id text,
  status text not null, summary jsonb not null, failure_message text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (order_id, idempotency_key)
);
create table if not exists checkout_idempotency (
  customer_id text not null, idempotency_key text not null, response jsonb not null,
  created_at timestamptz not null default now(), primary key (customer_id, idempotency_key)
);

-- Account contacts are separate from immutable order snapshots.
create table if not exists customer_ordering_contacts (
  customer_id text primary key,
  phone text not null check (length(btrim(phone)) between 1 and 100)
);

-- Static catalog photo bytes stay outside the frequently read ordering snapshot.
create table if not exists ordering_menu_images (
  store_id text not null,
  id text not null,
  type text not null check (type in ('image/jpeg', 'image/png', 'image/webp')),
  bytes bytea not null check (octet_length(bytes) between 1 and 2097152),
  primary key (store_id, id)
);
create table if not exists realtime_revisions (
  scope_kind text not null, scope_id text not null, topic text not null,
  revision bigint not null default 1, value_hash text not null,
  primary key (scope_kind, scope_id, topic)
);
create table if not exists realtime_grants (
  subject_kind text not null, subject_id text not null,
  scope_kind text not null, scope_id text not null, topic text not null,
  primary key (subject_kind, subject_id, scope_kind, scope_id, topic)
);
create table if not exists runtime_job_dispatches (
  id uuid primary key,
  run_id text,
  visibility_deadline timestamptz not null,
  created_at timestamptz not null default now()
);

create table if not exists runtime_jobs (
  key text primary key,
  kind text not null check (kind in ('order', 'group-payment', 'group-checkout', 'group-settlement', 'email', 'push', 'customer-membership', 'delivery-tip')),
  entity_id text not null,
  related_id text,
  due_at timestamptz not null,
  fingerprint text not null,
  generation integer not null default 1,
  dispatch_id uuid not null references runtime_job_dispatches(id),
  status text not null default 'pending' check (status in ('pending', 'running', 'done', 'blocked', 'obsolete')),
  run_id text,
  attempts integer not null default 0,
  last_error_code text,
  updated_at timestamptz not null default now()
);
create index if not exists runtime_jobs_dispatch on runtime_jobs(dispatch_id);
create index if not exists runtime_jobs_pending on runtime_jobs(due_at) where status in ('pending', 'running');

create table if not exists runtime_stripe_events (
  id text primary key,
  created_at timestamptz not null default now()
);

-- Additive extension for pre-existing deployments: no changes to pending job generations.
alter table runtime_jobs drop constraint if exists runtime_jobs_kind_check;
alter table runtime_jobs add constraint runtime_jobs_kind_check
  check (kind in ('order','group-payment','group-checkout','group-settlement','email','push','customer-membership','delivery-tip'));

-- Active delivery sharing. Revocation and position changes publish metadata only.
CREATE TABLE IF NOT EXISTS delivery_tracking (
  actor_id text PRIMARY KEY,
  version uuid NOT NULL,
  session_id integer REFERENCES sessions(id) ON DELETE SET NULL,
  order_id text,
  customer_id text,
  rider_id text,
  vehicle text CHECK (vehicle IN ('car', 'scooter', 'bike')),
  sequence integer NOT NULL DEFAULT 0,
  latitude double precision,
  longitude double precision,
  received_at timestamptz,
  CHECK ((order_id IS NULL) = (session_id IS NULL) AND
         (order_id IS NULL) = (customer_id IS NULL) AND
         (order_id IS NULL) = (rider_id IS NULL) AND
         (order_id IS NULL) = (vehicle IS NULL)),
  CHECK ((latitude IS NULL) = (longitude IS NULL) AND
         (latitude IS NULL) = (received_at IS NULL) AND
         (order_id IS NOT NULL OR received_at IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS delivery_tracking_order ON delivery_tracking(order_id);
CREATE INDEX IF NOT EXISTS delivery_tracking_session ON delivery_tracking(session_id);
CREATE INDEX IF NOT EXISTS delivery_tracking_rider ON delivery_tracking(rider_id);

CREATE OR REPLACE FUNCTION release_delivery_tracking_on_signout() RETURNS trigger
LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  IF OLD.session_id IS NOT NULL AND NEW.session_id IS NULL AND NEW.version = OLD.version THEN
    NEW.version := gen_random_uuid();
    NEW.order_id := NULL;
    NEW.customer_id := NULL;
    NEW.rider_id := NULL;
    NEW.vehicle := NULL;
    NEW.sequence := 0;
    NEW.latitude := NULL;
    NEW.longitude := NULL;
    NEW.received_at := NULL;
    INSERT INTO realtime_revisions(scope_kind, scope_id, topic, value_hash)
    VALUES ('customer', OLD.customer_id, 'delivery-tracking', 'delivery-tracking-v1')
    ON CONFLICT (scope_kind, scope_id, topic) DO UPDATE SET revision = realtime_revisions.revision + 1;
  END IF;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER delivery_tracking_signout BEFORE UPDATE ON delivery_tracking
  FOR EACH ROW EXECUTE FUNCTION release_delivery_tracking_on_signout();

CREATE TABLE IF NOT EXISTS pizzaos_demo_transfer_receipts (
  demo_id text PRIMARY KEY,
  request_id uuid NOT NULL UNIQUE,
  document jsonb NOT NULL,
  CHECK (document->>'demoId' IS NOT DISTINCT FROM demo_id
    AND document->>'requestId' IS NOT DISTINCT FROM request_id::text)
);

CREATE TABLE IF NOT EXISTS pizzaos_restaurant_onboarding (
  id text PRIMARY KEY,
  owner_id text NOT NULL UNIQUE,
  owner_email text NOT NULL,
  details jsonb NOT NULL,
  store_id text NOT NULL UNIQUE,
  provisioned boolean NOT NULL DEFAULT false,
  customer_id text UNIQUE,
  checkout_id text,
  subscription_id text UNIQUE,
  subscription_status text,
  renews boolean,
  period_ends_at timestamptz,
  first_failure_at timestamptz,
  delinquent_invoice_id text,
  paid_initial boolean NOT NULL DEFAULT false,
  billing_allowed_until timestamptz,
  connect_account_id text UNIQUE,
  connect_ready boolean NOT NULL DEFAULT false,
  connect_status text NOT NULL DEFAULT 'not_connected',
  oauth_state text UNIQUE,
  oauth_expires_at timestamptz,
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_attribute WHERE attrelid='pizzaos_restaurant_onboarding'::regclass
      AND attname='connect_invitation' AND NOT attisdropped
  ) THEN
    ALTER TABLE pizzaos_restaurant_onboarding ADD COLUMN IF NOT EXISTS connect_invitation jsonb;
  END IF;
END $$;
-- Avoid taking ACCESS EXCLUSIVE for an installed column used by catalog reads.
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_attribute
    WHERE attrelid='pizzaos_restaurant_onboarding'::regclass
      AND attname='adopting_existing_store' AND NOT attisdropped
  ) THEN
    ALTER TABLE pizzaos_restaurant_onboarding ADD COLUMN IF NOT EXISTS adopting_existing_store boolean NOT NULL DEFAULT false;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_attribute WHERE attrelid='pizzaos_restaurant_onboarding'::regclass
      AND attname='commercial' AND NOT attisdropped
  ) THEN
    ALTER TABLE pizzaos_restaurant_onboarding
      ADD COLUMN commercial jsonb,
      ADD COLUMN trial_location text,
      DROP CONSTRAINT IF EXISTS pizzaos_restaurant_onboarding_owner_id_key;
  END IF;
END $$;
-- A transferred store neither starts a trial nor occupies the owner's direct Grow registration.
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_attribute WHERE attrelid='pizzaos_restaurant_onboarding'::regclass
      AND attname='transferred' AND NOT attisdropped
  ) THEN
    ALTER TABLE pizzaos_restaurant_onboarding ADD COLUMN transferred boolean NOT NULL DEFAULT false;
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS pizzaos_registration_direct_owner ON pizzaos_restaurant_onboarding(owner_id)
  WHERE commercial IS NULL AND NOT transferred;
DROP INDEX IF EXISTS pizzaos_registration_legacy_owner;
CREATE UNIQUE INDEX IF NOT EXISTS pizzaos_trial_location ON pizzaos_restaurant_onboarding(trial_location) WHERE trial_location IS NOT NULL;
CREATE TABLE IF NOT EXISTS pizzaos_proposals (
  id text PRIMARY KEY,
  revision integer NOT NULL,
  payload jsonb NOT NULL
);
CREATE TABLE IF NOT EXISTS pizzaos_agreement_editions (
  edition integer PRIMARY KEY,
  digest text NOT NULL,
  documents jsonb NOT NULL,
  announced_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  announced_by text NOT NULL
);
CREATE TABLE IF NOT EXISTS pizzaos_agreement_receipts (
  id text PRIMARY KEY,
  registration_id text NOT NULL REFERENCES pizzaos_restaurant_onboarding(id),
  edition integer NOT NULL REFERENCES pizzaos_agreement_editions(edition),
  actor_id text NOT NULL,
  email text NOT NULL,
  full_name text NOT NULL,
  restaurant text NOT NULL,
  capacity text NOT NULL CHECK (capacity IN ('owner','representative')),
  conditions_accepted boolean NOT NULL CHECK (conditions_accepted),
  processing_accepted boolean NOT NULL CHECK (processing_accepted),
  privacy_read boolean NOT NULL CHECK (privacy_read),
  accepted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(registration_id,edition,actor_id)
);
CREATE TABLE IF NOT EXISTS pizzaos_agreement_checks (
  receipt_id text PRIMARY KEY REFERENCES pizzaos_agreement_receipts(id),
  checked_by text NOT NULL,
  checked_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE IF NOT EXISTS pizzaos_restaurant_invoices (
  id text PRIMARY KEY,
  registration_id text NOT NULL REFERENCES pizzaos_restaurant_onboarding(id),
  document jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS pizzaos_restaurant_invoices_registration ON pizzaos_restaurant_invoices(registration_id);

CREATE TABLE IF NOT EXISTS pizzaos_restaurant_billing_vat_changes (
  registration_id text NOT NULL REFERENCES pizzaos_restaurant_onboarding(id),
  request_id text NOT NULL,
  expected_id text,
  expected_value text,
  next_value text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'invalid')),
  PRIMARY KEY (registration_id, request_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS pizzaos_restaurant_billing_vat_pending
  ON pizzaos_restaurant_billing_vat_changes(registration_id) WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS delivery_tips (
  id uuid PRIMARY KEY,
  order_id text NOT NULL,
  store_id text NOT NULL,
  stripe_account text NOT NULL,
  intent_id text,
  rider_id text,
  rider_name text,
  recipient text NOT NULL CHECK (recipient IN ('rider','store','both')),
  amount_cents integer NOT NULL CHECK (amount_cents BETWEEN 100 AND 2000),
  rider_cents integer NOT NULL CHECK (rider_cents >= 0),
  store_cents integer NOT NULL CHECK (store_cents >= 0),
  phase text NOT NULL CHECK (phase IN ('pending','action','processing','paid','cancelled')),
  adjustment text CHECK (adjustment IN ('refunded','partial_refund','disputed','dispute_lost')),
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  settled_at timestamptz,
  settled_by text,
  revision integer NOT NULL DEFAULT 1,
  provider_revision integer NOT NULL DEFAULT 0,
  CHECK (rider_cents + store_cents = amount_cents),
  CHECK (rider_cents = CASE recipient WHEN 'rider' THEN amount_cents WHEN 'both' THEN (amount_cents+1)/2 ELSE 0 END),
  CHECK ((rider_cents > 0) = (rider_id IS NOT NULL AND rider_name IS NOT NULL)),
  CHECK ((phase = 'paid') = (paid_at IS NOT NULL)),
  CHECK ((settled_at IS NULL) = (settled_by IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS delivery_tips_live_order ON delivery_tips(order_id) WHERE phase <> 'cancelled';
CREATE UNIQUE INDEX IF NOT EXISTS delivery_tips_provider ON delivery_tips(stripe_account,intent_id) WHERE intent_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS delivery_tips_ledger ON delivery_tips(store_id,paid_at DESC,id DESC) WHERE paid_at IS NOT NULL;

-- Version zero is the shipped catalogue. Only an explicit publication changes the public pointer.
CREATE TABLE IF NOT EXISTS pizzaos_site_versions (
  revision integer PRIMARY KEY,
  content jsonb NOT NULL,
  author text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS pizzaos_site_publications (
  revision integer PRIMARY KEY,
  published_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS pizzaos_site_images (
  id text PRIMARY KEY,
  image bytea NOT NULL
);
CREATE TABLE IF NOT EXISTS pizzaos_site_leads (
  id text PRIMARY KEY,
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  revision integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'new',
  notes text NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS pizzaos_site_events (
  id text PRIMARY KEY,
  kind text NOT NULL,
  attribution jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pizzaos_site_leads_recent ON pizzaos_site_leads(created_at DESC,id DESC);
