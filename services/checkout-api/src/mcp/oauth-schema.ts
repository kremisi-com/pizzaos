export const mcpOAuthSchemaSql = `
CREATE TABLE IF NOT EXISTS pizzaos_mcp_oauth_records (
  kind text NOT NULL,
  id text NOT NULL,
  document jsonb NOT NULL,
  expires_at timestamptz NOT NULL,
  PRIMARY KEY(kind,id)
);
CREATE INDEX IF NOT EXISTS pizzaos_mcp_oauth_records_expiry ON pizzaos_mcp_oauth_records(expires_at);
CREATE INDEX IF NOT EXISTS pizzaos_mcp_oauth_records_uid ON pizzaos_mcp_oauth_records(kind,(document->>'uid'));
CREATE INDEX IF NOT EXISTS pizzaos_mcp_oauth_records_grant ON pizzaos_mcp_oauth_records(kind,(document->>'grantId'));
`;
