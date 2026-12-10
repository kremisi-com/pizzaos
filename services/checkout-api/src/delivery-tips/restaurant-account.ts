import type { Pool, PoolClient } from "pg";

/** Reuse the restaurant's authoritative Connect link; a reservation holds its row until commit. */
export function createRestaurantTipAccountResolver(pool: Pool, configured: boolean) {
  return async (storeId: string, connection?: PoolClient, reserve = false): Promise<string | null> => {
    if (!configured) return null;
    if (reserve && !connection) throw new Error("La riserva della mancia richiede la transazione autorevole.");
    const result = await (connection ?? pool).query<{ connect_account_id: string }>(`
      SELECT connect_account_id FROM pizzaos_restaurant_onboarding
      WHERE store_id=$1 AND provisioned AND connect_ready AND connect_account_id IS NOT NULL
      ${reserve ? "FOR SHARE" : ""}
    `, [storeId]);
    return result.rows[0]?.connect_account_id ?? null;
  };
}
