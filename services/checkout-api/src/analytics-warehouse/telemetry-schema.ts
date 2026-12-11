export const warehouseMenuTelemetrySchemaSql = `
CREATE TABLE IF NOT EXISTS warehouse_menu_interactions_daily (
  epoch uuid NOT NULL,
  store_id text NOT NULL,
  local_date date NOT NULL,
  menu_id text NOT NULL,
  layout_revision text NOT NULL CHECK(layout_revision ~ '^[0-9a-f]{64}$'),
  section_id text NOT NULL,
  position_index integer NOT NULL CHECK(position_index >= 0),
  product_id text NOT NULL,
  impressions bigint NOT NULL CHECK(impressions >= 0),
  clicks bigint NOT NULL CHECK(clicks >= 0),
  PRIMARY KEY(epoch,store_id,local_date,menu_id,layout_revision,section_id,position_index,product_id)
);
CREATE OR REPLACE VIEW warehouse_menu_telemetry_epoch AS
  SELECT epoch FROM warehouse_publication WHERE id=1 AND source_bootstrapped_at IS NOT NULL;
`;
