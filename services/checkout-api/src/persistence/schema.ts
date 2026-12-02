/** Applied explicitly by migrations or isolated tests, never by opening a repository. */
export const entitySchemaSql = `
CREATE TABLE IF NOT EXISTS ordering_entity_resources (
  namespace text NOT NULL CHECK (length(namespace) BETWEEN 1 AND 200),
  id text NOT NULL CHECK (length(id) BETWEEN 1 AND 200),
  PRIMARY KEY (namespace, id)
);
CREATE TABLE IF NOT EXISTS ordering_entity_records (
  namespace text NOT NULL CHECK (length(namespace) BETWEEN 1 AND 200),
  id text NOT NULL CHECK (length(id) BETWEEN 1 AND 200),
  version bigint NOT NULL CHECK (version BETWEEN 1 AND 9007199254740991),
  document jsonb NOT NULL CHECK (jsonb_typeof(document) = 'object'),
  store_id text CHECK (length(store_id) BETWEEN 1 AND 200),
  customer_id text CHECK (length(customer_id) BETWEEN 1 AND 200),
  order_id text CHECK (length(order_id) BETWEEN 1 AND 200),
  group_id text CHECK (length(group_id) BETWEEN 1 AND 200),
  PRIMARY KEY (namespace, id)
);
CREATE INDEX IF NOT EXISTS ordering_entity_records_namespace_id
  ON ordering_entity_records (namespace, id COLLATE "C");
CREATE INDEX IF NOT EXISTS ordering_entity_records_store
  ON ordering_entity_records (namespace, store_id, id COLLATE "C");
CREATE INDEX IF NOT EXISTS ordering_entity_records_customer
  ON ordering_entity_records (namespace, customer_id, id COLLATE "C");
CREATE INDEX IF NOT EXISTS ordering_entity_records_order
  ON ordering_entity_records (namespace, order_id, id COLLATE "C");
CREATE INDEX IF NOT EXISTS ordering_entity_records_group
  ON ordering_entity_records (namespace, group_id, id COLLATE "C");
`;
