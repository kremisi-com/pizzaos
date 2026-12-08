export interface RestaurantRegistrationInput {
  firstName: string;
  lastName: string;
  phone: string;
  restaurantName: string;
  address: string;
}

export interface RestaurantRegistration {
  details: RestaurantRegistrationInput;
  email: string;
  stage: "plan" | "payment_pending" | "preparation";
  storeId: string | null;
}

export interface RestaurantPlan {
  name: "Grow";
  amountCents: number;
  currency: "eur";
  interval: "month";
}

export interface RestaurantRegistrationView {
  registration: RestaurantRegistration | null;
  plan: RestaurantPlan;
}

export type RestaurantConnectStatus = "not_connected" | "action_required" | "verifying" | "ready" | "restricted";
export type RestaurantBillingStatus = "pending" | "active" | "grace" | "suspended" | "ending" | "ended";

export interface RestaurantInvoice {
  id: string;
  number: string | null;
  status: string;
  totalCents: number;
  paidCents: number;
  dueCents: number;
  createdAt: string;
  /** Data di emissione del documento Stripe, se disponibile. */
  issuedAt: string | null;
  paidAt: string | null;
  url: string | null;
}

export type RestaurantPublicationBlocker =
  | "first_payment" | "store_not_provisioned" | "billing" | "stripe" | "address" | "menu" | "ordering_domain";

export type RestaurantPublication =
  | { status: "pilot" | "published" | "ready"; blockers: [] }
  | { status: "blocked"; blockers: RestaurantPublicationBlocker[] };

export interface RestaurantStoreOverview {
  storeId: string | null;
  registrationId: string | null;
  name: string;
  email: string | null;
  billingStatus: RestaurantBillingStatus | null;
  connectStatus: RestaurantConnectStatus | null;
  renews: boolean | null;
  periodEndsAt: string | null;
  graceEndsAt: string | null;
  publishedAt: string | null;
  subdomain: string | null;
  canPublish: boolean;
  /** Requisiti di pubblicazione condivisi soltanto con il superadmin. */
  publication?: RestaurantPublication;
  canManage: boolean;
  canStartExistingGrowCheckout?: boolean;
  invoices: RestaurantInvoice[];
}

export interface RestaurantPlatformOverview {
  restaurants: RestaurantStoreOverview[];
  collectedCents: number;
  outstandingCents: number;
  upcomingRenewals: number;
}
