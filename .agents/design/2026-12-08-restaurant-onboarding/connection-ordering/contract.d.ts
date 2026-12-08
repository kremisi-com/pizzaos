import type { RestaurantStoreOverview } from "@pizzaos/domain";

export interface RestaurantConnection {
  /** Solo il titolare ottiene un link Stripe per il proprio conto. */
  connect(storeId: string, mode: "new" | "existing"): Promise<{ url: string }>;
  /** Solo il super admin pubblica quando tutti i requisiti sono pronti. */
  publish(storeId: string, subdomain: string): Promise<RestaurantStoreOverview>;
}
