export const xmenuSchemaSql = `
CREATE TABLE IF NOT EXISTS warehouse_xmenu_history (
  epoch uuid NOT NULL,
  store_id text NOT NULL,
  local_date date NOT NULL,
  minute integer NOT NULL CHECK (minute BETWEEN 0 AND 1439 AND minute % 15 = 0),
  mode text NOT NULL CHECK (mode IN ('pickup', 'delivery')),
  orders integer NOT NULL CHECK (orders > 0),
  pizzas integer CHECK (pizzas >= 0),
  estimated_time_orders integer NOT NULL CHECK (estimated_time_orders BETWEEN 0 AND orders),
  imported_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(epoch,store_id,local_date,minute,mode)
);
`;
