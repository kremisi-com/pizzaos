export const warehouseForecastSchemaSql = `
CREATE TABLE IF NOT EXISTS warehouse_forecast_runs (
  epoch uuid NOT NULL,
  store_id text NOT NULL,
  target_date date NOT NULL,
  issued_at timestamptz NOT NULL,
  source_observed_at timestamptz NOT NULL,
  model_version text NOT NULL,
  PRIMARY KEY (epoch, store_id, target_date)
);
ALTER TABLE warehouse_forecast_runs ADD COLUMN IF NOT EXISTS weekly jsonb;
CREATE TABLE IF NOT EXISTS warehouse_slot_forecasts (
  epoch uuid NOT NULL,
  store_id text NOT NULL,
  target_date date NOT NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  capacity integer NOT NULL,
  expected_orders integer,
  lower_orders integer,
  upper_orders integer,
  samples integer[] NOT NULL,
  PRIMARY KEY (epoch, store_id, target_date, starts_at, ends_at),
  FOREIGN KEY (epoch, store_id, target_date) REFERENCES warehouse_forecast_runs ON DELETE CASCADE
);
`;
