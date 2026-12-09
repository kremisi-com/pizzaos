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

CREATE TABLE IF NOT EXISTS pizzaos_ai_tracking (
  id boolean PRIMARY KEY CHECK (id),
  tracking_since timestamptz NOT NULL DEFAULT now()
);
INSERT INTO pizzaos_ai_tracking (id) VALUES (true) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS pizzaos_ai_requests (
  id uuid PRIMARY KEY,
  store_id text NOT NULL,
  action text NOT NULL,
  provider text NOT NULL,
  model text NOT NULL,
  sent_at timestamptz NOT NULL DEFAULT now(),
  input_tokens bigint,
  output_tokens bigint,
  total_tokens bigint,
  CHECK ((input_tokens IS NULL AND output_tokens IS NULL AND total_tokens IS NULL) OR
    (input_tokens IS NOT NULL AND output_tokens IS NOT NULL AND total_tokens IS NOT NULL AND
      input_tokens >= 0 AND output_tokens >= 0 AND total_tokens = input_tokens + output_tokens))
);
CREATE INDEX IF NOT EXISTS pizzaos_ai_requests_sent_at ON pizzaos_ai_requests(sent_at);
`;
