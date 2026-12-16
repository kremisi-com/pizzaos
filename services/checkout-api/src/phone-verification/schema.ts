/** Additive migration. Legacy qualification happens once, never on a runtime read. */
export const phoneVerificationSchemaSql = `
CREATE TABLE IF NOT EXISTS phone_verification_migrations(id text PRIMARY KEY);
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='customer_ordering_contacts'::regclass AND attname='verification_status' AND NOT attisdropped) THEN
    ALTER TABLE customer_ordering_contacts ADD COLUMN verification_status text NOT NULL DEFAULT 'missing' CHECK(verification_status IN ('missing','legacy','verified'));
  END IF;
END $$;
CREATE TABLE IF NOT EXISTS phone_verifications(
  id text PRIMARY KEY, customer_id text NOT NULL, request_id text NOT NULL,
  phone text NOT NULL, expected_phone text NOT NULL, channel text NOT NULL CHECK(channel IN ('sms','whatsapp')),
  status text NOT NULL CHECK(status IN ('pending','approved','uncertain','failed','expired')),
  environment text NOT NULL CHECK(environment IN ('test','production')),
  provider_id text, provider_name text NOT NULL DEFAULT 'twilio',
  ip_hash text NOT NULL, reserved_cents integer NOT NULL CHECK(reserved_cents>=0),
  check_attempts integer NOT NULL DEFAULT 0, checking_at timestamptz,
  created_at timestamptz NOT NULL, expires_at timestamptz NOT NULL, resend_at timestamptz NOT NULL,
  consumed_at timestamptz, UNIQUE(customer_id,request_id)
);
ALTER TABLE phone_verifications ADD COLUMN IF NOT EXISTS sandbox_provider boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS phone_verifications_quota ON phone_verifications(created_at);
CREATE INDEX IF NOT EXISTS phone_verifications_customer ON phone_verifications(customer_id,created_at);
CREATE INDEX IF NOT EXISTS phone_verifications_phone ON phone_verifications(phone,created_at);
CREATE INDEX IF NOT EXISTS phone_verifications_ip ON phone_verifications(ip_hash,created_at);
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='phone_verifications'::regclass AND attname='otp_digest' AND NOT attisdropped) THEN
  ALTER TABLE phone_verifications ADD COLUMN otp_digest text;
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='phone_verifications'::regclass AND attname='integration_id' AND NOT attisdropped) THEN
  ALTER TABLE phone_verifications ADD COLUMN integration_id text NOT NULL DEFAULT 'twilio_sms';
 END IF;
 IF NOT EXISTS (SELECT 1 FROM phone_verification_migrations WHERE id='meta-whatsapp-twilio-sms') THEN
  ALTER TABLE phone_verifications DROP CONSTRAINT IF EXISTS phone_verifications_status_check;
  ALTER TABLE phone_verifications ADD CONSTRAINT phone_verifications_status_check CHECK(status IN ('pending','approved','uncertain','failed','expired','superseded'));
  IF to_regclass('pizzaos_platform_integrations') IS NOT NULL THEN
   INSERT INTO pizzaos_platform_integrations(id,settings)
   SELECT target.id, settings || '{"mode":"disabled"}'::jsonb
   FROM pizzaos_platform_integrations CROSS JOIN (VALUES('meta_whatsapp'),('twilio_sms')) target(id)
   WHERE pizzaos_platform_integrations.id='phone'
   ON CONFLICT(id) DO NOTHING;
  END IF;
  INSERT INTO phone_verification_migrations(id) VALUES('meta-whatsapp-twilio-sms');
 END IF;
END $$;
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM phone_verification_migrations WHERE id='legacy-account-contacts') THEN
  IF to_regclass('ordering_entity_records') IS NOT NULL THEN
   INSERT INTO customer_ordering_contacts(customer_id,phone)
   SELECT DISTINCT ON (customer_id) customer_id, btrim(document->'value'->'contact'->>'phone')
   FROM ordering_entity_records WHERE namespace='ordering-orders' AND customer_id IS NOT NULL
     AND length(btrim(document->'value'->'contact'->>'phone')) BETWEEN 1 AND 100
   ORDER BY customer_id,document->'value'->>'createdAt' DESC,id DESC
   ON CONFLICT(customer_id) DO NOTHING;
  END IF;
  IF to_regclass('individual_ordering_state') IS NOT NULL THEN
   INSERT INTO customer_ordering_contacts(customer_id,phone)
   SELECT DISTINCT ON (entry.value->>'customerId') entry.value->>'customerId',btrim(entry.value->'contact'->>'phone')
   FROM individual_ordering_state state CROSS JOIN LATERAL jsonb_each(coalesce(state.snapshot->'orders','{}'::jsonb)) entry
   WHERE entry.value->>'customerId' IS NOT NULL AND length(btrim(entry.value->'contact'->>'phone')) BETWEEN 1 AND 100
   ORDER BY entry.value->>'customerId',entry.value->>'createdAt' DESC,entry.key DESC
   ON CONFLICT(customer_id) DO NOTHING;
  END IF;
  UPDATE customer_ordering_contacts SET verification_status='legacy' WHERE length(btrim(phone))>0;
  INSERT INTO phone_verification_migrations(id) VALUES('legacy-account-contacts');
 END IF;
END $$;
`;
