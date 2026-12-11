/**
 * One-time inventory of authoritative attempts that predate durable provider admission.
 * Runtime may only read this whitelist; the first resumed attempt binds its normal ledger
 * entry to the current environment, whose database and credentials remain isolated.
 */
export const platformLegacyOperationSchemaSql = `
CREATE TABLE IF NOT EXISTS pizzaos_platform_integration_migrations(id text PRIMARY KEY);
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pizzaos_platform_integration_migrations WHERE id='legacy-stripe-attempts') THEN
  IF to_regclass('ordering_entity_records') IS NOT NULL THEN
   INSERT INTO pizzaos_platform_integration_legacy_operations(integration_id,operation_key)
   SELECT 'stripe','order:'||coalesce(nullif(document->'value'->>'stripeAccount',''),'platform')||':payment:'||(document->'value'->>'id')
   FROM ordering_entity_records WHERE namespace='ordering-orders' AND document->'value'->>'method'='card'
    AND document->'value'->>'status'='pending_payment' AND document->'value'->>'id' IS NOT NULL
   ON CONFLICT DO NOTHING;
   INSERT INTO pizzaos_platform_integration_legacy_operations(integration_id,operation_key)
   SELECT 'stripe','order:'||coalesce(nullif(document->'value'->>'stripeAccount',''),'platform')||':addition:'||(document->'value'->>'id')
   FROM ordering_entity_records WHERE namespace='ordering-addition' AND document->'value'->>'method'='card'
    AND document->'value'->>'payment' IN ('requires_action','processing') AND document->'value'->>'id' IS NOT NULL
   ON CONFLICT DO NOTHING;
   INSERT INTO pizzaos_platform_integration_legacy_operations(integration_id,operation_key)
   SELECT 'stripe','order:'||coalesce(nullif(document->'value'->>'stripeAccount',''),'platform')||':'||(document->'value'->>'key')
   FROM ordering_entity_records WHERE namespace='ordering-group-payment' AND document->'value'->>'method'='card'
    AND document->'value'->>'kind'='share' AND document->'value'->>'status' IN ('requires_action','processing')
    AND length(document->'value'->>'key')>0
   ON CONFLICT DO NOTHING;
   INSERT INTO pizzaos_platform_integration_legacy_operations(integration_id,operation_key)
   SELECT 'stripe','membership:'||(document->'value'->>'customerId')||':'||(document->'value'->>'storeId')||':'||(document->'value'->>'purchaseRequestId')
   FROM ordering_entity_records WHERE namespace='ordering-customerMemberships' AND document->'value'->>'status'='pending'
    AND document->'value'->>'customerId' IS NOT NULL AND document->'value'->>'storeId' IS NOT NULL
    AND length(document->'value'->>'purchaseRequestId')>0
   ON CONFLICT DO NOTHING;
  END IF;
  IF to_regclass('delivery_tips') IS NOT NULL THEN
   INSERT INTO pizzaos_platform_integration_legacy_operations(integration_id,operation_key)
   SELECT 'stripe','tip:'||stripe_account||':'||id::text FROM delivery_tips WHERE phase IN ('pending','action','processing')
   ON CONFLICT DO NOTHING;
  END IF;
  IF to_regclass('pizzaos_restaurant_onboarding') IS NOT NULL THEN
   INSERT INTO pizzaos_platform_integration_legacy_operations(integration_id,operation_key)
   SELECT 'stripe','grow-checkout:'||id||':first' FROM pizzaos_restaurant_onboarding
   WHERE NOT paid_initial AND customer_id IS NOT NULL AND checkout_id IS NULL
   ON CONFLICT DO NOTHING;
  END IF;
  INSERT INTO pizzaos_platform_integration_migrations(id) VALUES('legacy-stripe-attempts');
 END IF;
END $$;
`;
