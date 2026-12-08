-- Parameters: $1 store ID, $2 email of the verified owner already on staff.
WITH target_store AS (
  SELECT id, document->'value' AS store
  FROM ordering_entity_records
  WHERE namespace='ordering-stores' AND id=$1
    AND nullif(document->'value'->>'orderingSubdomain','') IS NOT NULL
    AND current_database()='pizzaos_test'
  FOR SHARE
), owner_account AS (
  SELECT u.id::text AS id, u.email, u.name
  FROM users u
  JOIN target_store s ON true
  WHERE lower(u.email)=lower($2)
    AND (u."emailVerified" IS NOT NULL OR EXISTS(
      SELECT 1 FROM accounts a WHERE a."userId"::text=u.id::text AND a.provider='google'
    ))
    AND EXISTS (
      SELECT 1 FROM ordering_entity_records m
      WHERE m.namespace='ordering-memberships' AND m.document->'value'->>'storeId'=s.id
        AND lower(m.document->'value'->>'email')=lower(u.email)
      FOR SHARE
    )
  FOR SHARE OF u
)
INSERT INTO pizzaos_restaurant_onboarding(id,owner_id,owner_email,details,store_id,provisioned,adopting_existing_store)
SELECT gen_random_uuid()::text,u.id,u.email,
       jsonb_build_object('firstName',split_part(coalesce(u.name,''),' ',1),
                          'lastName',trim(substr(coalesce(u.name,''),length(split_part(coalesce(u.name,''),' ',1))+1)),
                          'phone',coalesce(s.store->>'contactPhone',''),
                          'restaurantName',s.store->>'name',
                          'address',coalesce(s.store->>'address','')),
       s.id,true,true
FROM target_store s CROSS JOIN owner_account u
ON CONFLICT DO NOTHING
RETURNING store_id,owner_email,adopting_existing_store;
