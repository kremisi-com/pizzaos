import type {
  RestaurantPlatformOverview, RestaurantRegistrationInput, RestaurantRegistrationView, RestaurantStoreOverview
} from "@pizzaos/domain";

/** Autenticazione, titolarità e ruolo sono verificati dal servizio. */
export interface RegistrationAndBilling {
  registration(): Promise<RestaurantRegistrationView>;
  saveRegistration(input: RestaurantRegistrationInput): Promise<RestaurantRegistrationView>;
  /** Ritorna allo stesso Checkout finché è aperto. */
  checkout(): Promise<{ url: string }>;
  platform(range: { from?: string; to?: string }): Promise<RestaurantPlatformOverview>;
  store(storeId: string): Promise<RestaurantStoreOverview>;
  portal(storeId: string): Promise<{ url: string }>;
  /** Fallisce con conflitto se il rinnovo su Stripe diverge dalla precondizione. */
  renewal(storeId: string, input: { expected: boolean; enabled: boolean }): Promise<RestaurantStoreOverview>;
}
