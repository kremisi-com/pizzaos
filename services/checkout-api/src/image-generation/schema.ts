/** Additive schema, applied by explicit migrations or isolated contract fixtures. */
export const imageGenerationSchemaSql = `
CREATE TABLE IF NOT EXISTS ordering_menu_image_generations (
  id uuid PRIMARY KEY,
  store_id text NOT NULL,
  draft_id text NOT NULL,
  product_id text NOT NULL,
  input_hash text NOT NULL,
  prompt text NOT NULL,
  actor jsonb NOT NULL,
  source_image_id text,
  image_id text,
  status text NOT NULL CHECK (status IN ('queued','running','succeeded','failed','uncertain')),
  message text,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS ordering_menu_image_generations_resource
  ON ordering_menu_image_generations(store_id,draft_id,product_id,created_at DESC,id);
CREATE UNIQUE INDEX IF NOT EXISTS ordering_menu_image_generations_active_resource
  ON ordering_menu_image_generations(store_id,draft_id,product_id) WHERE status IN ('queued','running');
`;
