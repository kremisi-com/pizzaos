import type { SiteAttribution } from "./site-cms";

export type RestaurantTrialPlan = "essential" | "grow";
export interface RestaurantOffer {
  revision: number;
  months: number;
  plans: { id: RestaurantTrialPlan; name: string; cents: number }[];
}
export interface RestaurantTrial {
  requestId: string;
  plan: RestaurantTrialPlan;
  revision: number;
  details: RestaurantRegistrationInput;
  attribution?: SiteAttribution;
}
export interface RestaurantCommercial {
  names: Record<RestaurantTrialPlan, string> & { complete?: string };
  awaitingVerification?: boolean;
  proposal?: { id:string; method:"stripe"|"wire"; pendingPublication:boolean; dueCents:number };
  revision: string;
  plan: RestaurantTrialPlan | "complete";
  amountCents: number;
  method: "trial" | "wire" | "stripe";
  trialEndsAt: string;
  nextPlan?: RestaurantTrialPlan;
  nextCents?: number;
  alternativeCents?: number;
  adjustmentCents?: number;
  checkoutPending?: boolean;
  recoveryEndsAt?: string;
}
export type RestaurantCommercialChange = { revision: string } & (
  | { action: "plan"; plan: RestaurantTrialPlan }
  | { action: "price" | "wire"; cents: number }
  | { action: "extend"; until: string }
  | { action: "cancel" | "resume" }
);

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
  name: string;
  amountCents: number;
  currency: "eur";
  interval: "month";
}

export interface RestaurantRegistrationView {
  registration: RestaurantRegistration | null;
  plan: RestaurantPlan;
  offer?: RestaurantOffer;
  trialEndsAt?: string;
  trialRequestId?: string;
  initialPlan?: RestaurantTrialPlan | "complete";
  privateProposals?: {id:string;name:string;plan:string}[];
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
  hasPdf?: boolean;
}

export interface RestaurantBillingDetails {
  name: string | null;
  email: string | null;
  line1: string | null;
  line2: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  country: string | null;
}

export type RestaurantBillingDetailsPatch = Partial<{
  [K in keyof RestaurantBillingDetails]: { expected: RestaurantBillingDetails[K]; value: RestaurantBillingDetails[K] };
}>;

export interface RestaurantBillingVat { id: string; value: string }
export interface RestaurantBillingVatChange {
  requestId: string;
  expected: RestaurantBillingVat | null;
  value: string | null;
}

export interface RestaurantBillingCard {
  revision: string;
  brand: string;
  last4: string;
  expMonth: number;
  expYear: number;
}

export interface RestaurantBillingProfile {
  details: RestaurantBillingDetails;
  vatIds: RestaurantBillingVat[];
  card: RestaurantBillingCard | null;
  pendingVat?: RestaurantBillingVatChange;
}

export interface RestaurantCardSetup { id: string; clientSecret: string }
export interface RestaurantCardSetupConfirmation { setupId: string; expected: string | null }

export type RestaurantInvoicePayment =
  | { status: "ready"; clientSecret: string; paymentMethodId: string | null; actionRequired: false }
  | { status: "ready"; clientSecret: string; paymentMethodId: null; actionRequired: true; actionCard: { brand: string; last4: string } | null }
  | { status: "paid" | "processing" | "retry" | "unavailable" };

export type RestaurantInvoicePaymentChoice =
  | { method: "saved"; expectedDueCents: number; expectedCardRevision: string }
  | { method: "new"; expectedDueCents: number };

export type AgreementCapacity = "owner" | "representative";
export type AgreementDocument = "condizioni" | "trattamento" | "privacy";
export interface AgreementAcceptance {
  expected: string;
  capacity: AgreementCapacity;
  conditions: true;
  processing: true;
  privacyRead: true;
}
export interface AgreementReceipt {
  id: string;
  fullName: string;
  email: string;
  restaurant: string;
  capacity: AgreementCapacity;
  acceptedAt: string;
  checkedAt: string | null;
}
export interface AgreementSummary {
  canSign: boolean;
  version: string | null;
  announcedAt: string | null;
  effectiveAt: string | null;
  receipt: AgreementReceipt | null;
  reviewRequired: boolean;
  missedDeadlines?: { version: string; effectiveAt: string; acceptedAt: string | null }[];
}
export interface AgreementEdition {
  version: string;
  documents: Record<AgreementDocument, { html: string; digest: string }>;
}
export interface AgreementPage {
  summary: AgreementSummary;
  fullName: string;
  restaurant: string;
  email: string;
  expected: string;
  current: AgreementEdition;
  history: { edition: AgreementEdition; receipt: AgreementReceipt }[];
}
export interface AgreementNotice {
  previous: string | null;
  candidate: string;
}
export interface AgreementApproval { receiptId: string; checkedRegister: true }

export type RestaurantPublicationBlocker =
  | "agreements"
  | "first_payment" | "store_not_provisioned" | "billing" | "stripe" | "address" | "menu" | "ordering_domain";

export type RestaurantPublication =
  | { status: "pilot" | "published" | "ready"; blockers: [] }
  | { status: "blocked"; blockers: RestaurantPublicationBlocker[] };

export interface RestaurantSiteVisibility { hidden: boolean; revision: string }
export interface RestaurantSiteVisibilityChange { hidden: boolean; expectedRevision: string }
export interface PlatformAiUsage {
  month: string;
  trackingSince: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  unmeasuredRequests: number;
}

export interface RestaurantStoreOverview {
  simulatedCard?: true;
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
  agreements?: AgreementSummary;
  siteVisibility?: RestaurantSiteVisibility;
  cashOrders?: { enabled: boolean; revision: string };
  canManage: boolean;
  commercial?: RestaurantCommercial;
  canManageBilling?: boolean;
  canStartExistingGrowCheckout?: boolean;
  /** Superadmin only. POST connect/invite requires exactly this revision.
   * An uncertain dispatch must be reconciled before another attempt. */
  connectInvitation?: {
    revision: string;
    attemptId: string | null;
    status: "uncertain" | "sent" | "failed" | null;
  };
  invoices: RestaurantInvoice[];
}

export type AgentId = "coordinator" | "product" | "tech" | "qa" | "security" | "operations" | "payments" | "business" | "marketing";

export interface AgentRun {
  id: string;
  status: "queued" | "running" | "failed" | "completed";
}

export interface AgentReport {
  capturedAt: string;
  revision: string;
  summary: string;
  objectives: string[];
  agents: { id: AgentId; name: string; mission: string; assessment: string; reviewedAt?: string; revision?: string }[];
  tasks: {
    id: string;
    title: string;
    owner: AgentId;
    collaborators: AgentId[];
    priority: "P0" | "P1" | "P2" | "P3" | "Futuro";
    criterion: string;
    dependencies: string;
    status: "Da decidere" | "In corso" | "Da avviare" | "Completata" | "Condizionale";
  }[];
}

export interface RestaurantPlatformOverview {
  copyDestinations?: import("./store-duplication").StoreCopyDestination[];
  /** Deployment serving this console. Absent for an unclassified local runtime. */
  releaseTarget?: import("./release-target").ReleaseTarget;
  /** Authoritative environment of restaurants. The technical pilot has no commercial environment. */
  environment?: "sandbox" | "production";
  canReadAgents?: boolean;
  sentryPilot?: boolean;
  commercialStores?: import("./store-duplication").CommercialStore[];
  restaurants: RestaurantStoreOverview[];
  collectedCents: number;
  outstandingCents: number;
  upcomingRenewals: number;
}
