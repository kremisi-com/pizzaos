export const storeStripeSchemaSql = `
CREATE TABLE IF NOT EXISTS store_stripe_accounts (
  environment text NOT NULL CHECK (environment IN ('test', 'production')),
  store_id text NOT NULL,
  account_id text CHECK (account_id ~ '^acct_[A-Za-z0-9]+$'),
  enabled boolean NOT NULL DEFAULT false,
  readiness text NOT NULL DEFAULT 'unlinked' CHECK (readiness IN ('unlinked', 'action_required', 'pending', 'ready', 'restricted')),
  revision integer NOT NULL CHECK (revision > 0),
  creation_id uuid,
  creation_started_at timestamptz,
  PRIMARY KEY (environment, store_id),
  UNIQUE (environment, account_id),
  CHECK ((creation_id IS NULL) = (creation_started_at IS NULL)),
  CHECK ((account_id IS NULL) = (readiness = 'unlinked')),
  CHECK (account_id IS NULL OR creation_id IS NULL)
);
`;
