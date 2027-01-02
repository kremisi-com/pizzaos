import type { InventoryInput, InventoryReceipt } from "./inventory-import";
import type { IndividualActor, IndividualApi, IndividualCart, IndividualCheckout, IndividualCheckoutResult, IndividualOrder, IndividualSlot, IndividualStore, IndividualSession, IndividualAction, IndividualQuote, IndividualAdditionQuote, IndividualAdditionRequest, IndividualLine, StoreAddressCandidate } from "@pizzaos/domain";
import type { OperationalBoardApi, OperationalSettings, OperationalWork } from "@pizzaos/domain";
import type { OperationalPlanningInput, OperationalRoadTime } from "./operational-planning";
import type { FoodPreferences, MenuDraft, MenuWorkspace } from "@pizzaos/domain";
import type { StoreAddressGeocoder } from "./store-address";
import type { Diagnostics } from "./diagnostics";
import type { MenuImages } from "./menu-images";
import type { JobOutcome } from "./jobs/contract";
import type { OrderingContext, OrderingSelection } from "./ordering-selection";
import type { MenuImportInput, MenuImportPreview, MenuImportReceipt } from "./mcp/demo-contract";
import type { CartPriceRequest, CartPriceView } from "@pizzaos/domain";
import type { PriceCatalog, PriceWindow } from "./cart-prices";
export type { OrderingContext, OrderingSelection, OrderingReservationPlan } from "./ordering-selection";

/** Frozen legacy evidence retained for the entity-storage migration; no runtime producer. */
export interface LegacyOrderingEvent { cursor: number; storeId: string; orderId: string; revision: number; }

export interface ProductionOrder extends IndividualOrder {
  riderMinutes?: {out:number;back:number};
  operatorEdits?: { actorId: string; at: string; previous: IndividualQuote; lines: IndividualLine[]; production?: ProductionOrder["production"];
    differenceCents: number; settledDifferenceCents?: number; override: boolean }[];
  production?: { routingToken: string; work: OperationalWork[] };
  operationalSequence?: { departureId: string; position: number };
}
export type OperationalBoardService = {
  confirmStaffing(actor: IndividualActor | null, storeId: string, input: import("@pizzaos/domain").StaffingProposalConfirmation): Promise<import("@pizzaos/domain").OperationalSetup>;
  load(actor: IndividualActor | null, storeId: string): Promise<import("@pizzaos/domain").RiderLoad>;
  availability(actor: IndividualActor | null, storeId: string, input: unknown): Promise<void>;
  startLoad(actor: IndividualActor | null, storeId: string, input: unknown): Promise<void>;
} & {
  [K in keyof OperationalBoardApi]: (actor: IndividualActor | null, ...args: Parameters<OperationalBoardApi[K]>) => ReturnType<OperationalBoardApi[K]>;
};
export interface OrderingState {
  storeClassification?: Record<string, import("@pizzaos/domain").CustomerClassificationWorkspace>;
  cartPriceWindows?: Record<string, PriceWindow>;
  /** Local transaction metadata, non-enumerable and never part of durable state or DTOs. */
  readonly __context?: OrderingContext;
  /** Private durable evidence from an authoritative provider cancellation, keyed by intent ID. */
  providerCancellationConfirmations?: Record<string, true>;
  orderPush?: import("./order-push/contract").OrderPushState;
  groupPaymentNotifications?: GroupPaymentNotification[];
  stores: Record<string, IndividualStore & { cashAuthorization?: { storeId: string; enabled: boolean; revision: string }; pendingCopySetup?: true; siteVisibility?: import("@pizzaos/domain").RestaurantSiteVisibility; operationalSettings?: OperationalSettings }>;
  memberships: { storeId: string; email: string }[];
  orders: Record<string, ProductionOrder>;
  idempotency: Record<string, { hash: string; orderId: string }>;
  /** Frozen legacy fields; canonical transitions no longer append or increment them. */
  events: LegacyOrderingEvent[];
  cursor: number;
  menuDrafts?: Record<string, { revision: number; drafts: MenuDraft[] }>;
  storeCopyReceipts?: Record<string, { fingerprint: string; storeId: string; name: string }>;
  inventoryReceipts?: Record<string, import("./inventory-import").InventoryReceiptRecord>;
  demoMenuReceipts?: Record<string, { storeId: string; fingerprint: string; receipt: MenuImportReceipt }>;
  foodPreferences?: Record<string, FoodPreferences>;
  groupReservations?: Record<string, { storeId: string; recipe: Record<string, number> }>;
  protectedOrderCalendars?: Record<string, Record<string, IndividualSlot[]>>;
}
/** Private transactional outbox source. Contains only the financed quota, never another participant's data. */
export interface GroupPaymentNotification {
  id: string; groupId: string; storeId: string; payer: { name: string; email: string };
  participantName: string; amountCents: number; status: "paid" | "refunded" | "refund_failed";
  occurredAt: string; lines: IndividualQuote["lines"]; attempt: number;
}
/** Write transactions serialize mutations; a thrown callback rolls back changes. */
export interface OrderingRepository {
  transact<T>(work: (state: OrderingState, context?: OrderingContext) => T | Promise<T>, selection?: OrderingSelection): Promise<T>;
  /** Detached committed read, without write locks or mutation decorators. Optional on in-memory fixtures. */
  read?<T>(work: (state: OrderingState, context?: OrderingContext) => T | Promise<T>, selection?: OrderingSelection): Promise<T>;
}
export interface ProviderPayment {
  id: string;
  status: "requires_action" | "processing" | "failed" | "paid" | "cancelled";
  clientSecret?: string;
  stripeAccount?: string;
  authenticationRequired?: boolean;
}
export interface ProviderRefund { id: string; status: "pending" | "failed" | "succeeded"; }
export interface OrderingPayments {
  acceptsSatispay?(account: string): Promise<boolean>;
  create(input: { wallet?: "satispay"; orderId: string; totalCents: number; key: string; stripeAccount?: string; reservedAt?: string }): Promise<ProviderPayment>;
  read(intentId: string): Promise<ProviderPayment>;
  cancel(intentId: string): Promise<ProviderPayment>;
  refund(input: { intentId: string; key: string; amountCents?: number }): Promise<ProviderRefund>;
  readRefund(refundId: string): Promise<ProviderRefund>;
}
export interface MenuOperations {
  updatePublishedSuggestions(actor: IndividualActor | null, storeId: string, mutation: import("@pizzaos/domain").PublishedProductSuggestionsMutation): Promise<MenuWorkspace>;
  updatePublished?(actor: IndividualActor | null, storeId: string, mutation: import("@pizzaos/domain").PublishedMenuMutation): Promise<MenuWorkspace>;
  workspace(actor: IndividualActor | null, storeId: string): Promise<MenuWorkspace>;
  saveDraft(actor: IndividualActor | null, storeId: string, revision: number, draft: MenuDraft): Promise<MenuWorkspace>;
  removeDraft(actor: IndividualActor | null, storeId: string, revision: number, draftId: string): Promise<MenuWorkspace>;
  previewPublication(actor: IndividualActor | null, storeId: string, revision: number, draftId: string): Promise<{ promotions: { id: string; title: string }[]; promotionRevision: string }>;
  publish(actor: IndividualActor | null, storeId: string, revision: number, draftId: string, promotionRevision?: string): Promise<MenuWorkspace>;
  imageAccess(actor: IndividualActor | null, storeId: string, imageId?: string): Promise<"published" | "private">;
  preferences(actor: IndividualActor | null): Promise<FoodPreferences>;
  savePreferences(actor: IndividualActor | null, value: FoodPreferences): Promise<FoodPreferences>;
}
/** Server-only trusted snapshots; never accepted from browser input. */
export interface GroupLockedLine { index: number; line: IndividualQuote["lines"][number]; recipe: Record<string, number>; }
export interface GroupCanonicalContext {
  groupId: string; reservationIds: string[]; lockedLines: GroupLockedLine[]; prepaidCents: number;
  priceWindow?: PriceWindow;
  priceParticipants?: string[];
  lineCustomerIds?: (string | null)[];
  simulatedPrepaidCents?: number;
  /** Original merchant accounts of paid shares; null identifies historical platform charges. */
  prepaidStripeAccounts?: (string | null)[];
}
export interface GroupLinePrice { lines: IndividualQuote["lines"]; subtotalCents: number; recipe: Record<string, number>; }
export interface GroupOrderingCapability {
  customerDocuments?: Pick<import("./customer-documents").CustomerDocumentStore, "read">;
  prepareRoads?: import("./checkout-roads").PrepareRoads;
  price(state: OrderingState, storeId: string, lines: IndividualLine[], reservationIds?: string[], priceWindow?: PriceWindow, participantId?: string): GroupLinePrice;
  priceCatalog(state: OrderingState, storeId: string): PriceCatalog;
  priceDisplay(state: OrderingState, storeId: string, window?: PriceWindow): IndividualStore;
  quote(state: OrderingState, cart: IndividualCart, context: GroupCanonicalContext, actor: IndividualActor, roads?: OperationalRoadTime): { quote: IndividualQuote; recipe: Record<string, number> };
  checkout(actor: IndividualActor, input: IndividualCheckout, context: GroupCanonicalContext): Promise<IndividualCheckoutResult>;
  authorizeOperator(state: OrderingState, actor: IndividualActor | null, storeId: string): void;
  refundAdditions(actor: IndividualActor, orderId: string, cashReturned: boolean, idempotencyKey: string): Promise<void>;
  attach(callbacks: { currentAttempt: (state: OrderingState, groupId: string, key: string) => boolean; refundOrder: (orderId: string) => Promise<void> }): void;
}
export interface SandboxActivation {
  storeId: string;
  menuId: string;
  promotionIds: readonly string[];
  configurationRevision: string;
}

export interface SandboxOrderKey {
  storeId: string;
  requestId: string;
}

export interface OrderingService {
  duplicateStore(actor: IndividualActor | null, storeId: string, input: import("@pizzaos/domain").StoreCopyRequest): Promise<import("@pizzaos/domain").StoreCopyResult>;
  operationalBoard?: OperationalBoardService;
  customerClassification?: {
    classification(actor: IndividualActor | null, storeId: string): Promise<import("@pizzaos/domain").CustomerClassificationWorkspace>;
    saveClassification(actor: IndividualActor | null, storeId: string, customerId: string, input: unknown): Promise<import("@pizzaos/domain").CustomerClassification>;
    saveTag(actor: IndividualActor | null, storeId: string, tagId: string, input: unknown): Promise<import("@pizzaos/domain").CustomerClassificationWorkspace>;
  };
  /** Product pricing only. No delivery address, slot, reservation or payment. */
  assistedProducts?(actor: IndividualActor, cart: IndividualCart): Promise<Pick<IndividualQuote, "lines" | "subtotalCents">>;
  customerCatalog?(storeId: string, actor: IndividualActor | null): Promise<IndividualStore>;
  menuTelemetryCatalog?(storeId: string): Promise<Pick<IndividualStore, "id" | "menu" | "orderingSubdomain" | "products" | "timeZone">>;
  sandbox?: {
    activate(actor: IndividualActor, input: SandboxActivation): Promise<IndividualStore>;
    checkout(operator: IndividualActor, customer: IndividualActor, key: SandboxOrderKey, input: Omit<IndividualCheckout, "idempotencyKey">): Promise<IndividualOrder>;
    order(operator: IndividualActor, customer: IndividualActor, key: SandboxOrderKey): Promise<IndividualOrder | null>;
    advance(operator: IndividualActor, customer: IndividualActor, key: SandboxOrderKey, revision: number, input: IndividualAction, rider?: IndividualActor): Promise<IndividualOrder>;
  };
  cartPrices?(storeId: string, input: CartPriceRequest, actor?: IndividualActor | null): Promise<CartPriceView>;
  demo?: {
    preview(actor: IndividualActor, input: MenuImportInput): Promise<MenuImportPreview>;
    apply(actor: IndividualActor, input: MenuImportInput, fingerprint: string): Promise<MenuImportReceipt>;
    status(actor: IndividualActor, storeId: string, requestId: string): Promise<MenuImportReceipt | null>;
    withStore<T>(actor: IndividualActor, storeId: string, action: () => Promise<T>): Promise<T>;
  };
  inventoryImport?: {
    preview(actor: IndividualActor, input: InventoryInput): Promise<InventoryReceipt & { fingerprint: string }>;
    apply(actor: IndividualActor, input: InventoryInput, signature: string): Promise<InventoryReceipt>;
    status(actor: IndividualActor, storeId: string, requestId: string): Promise<InventoryReceipt | null>;
  };
  inventory?: {
    names(actor: IndividualActor | null, storeId: string, ids: string[]): Promise<string[]>;
    save(actor: IndividualActor | null, storeId: string, mutation: import("@pizzaos/domain").InventoryMutation): Promise<IndividualStore>;
  };
  profile?: {
    save(actor: IndividualActor | null, store: import("@pizzaos/domain").StoreProfileInput, addressConfirmation?: string): Promise<IndividualStore>;
  };
  ingredients?: {
    preview(actor: IndividualActor | null, storeId: string, ingredientId: string): Promise<import("@pizzaos/domain").IngredientRemovalPlan>;
    remove(actor: IndividualActor | null, storeId: string, ingredientId: string, request: import("@pizzaos/domain").IngredientRemovalRequest): Promise<IndividualStore>;
  };
  group?: GroupOrderingCapability;
  menu?: MenuOperations;
  session(actor: IndividualActor | null): Promise<IndividualSession>;
  stores(actor?: IndividualActor | null): Promise<IndividualStore[]>;
  catalog(storeId: string, actor?: IndividualActor | null): Promise<IndividualStore>;
  operatorQuote(actor: IndividualActor | null, input: import("@pizzaos/domain").OperatorOrderPreview): Promise<IndividualQuote>;
  operatorOrder(actor: IndividualActor | null, input: import("@pizzaos/domain").OperatorOrderInput): Promise<IndividualOrder>;
  operatorContact(actor: IndividualActor | null, storeId: string, phone: string): Promise<import("./operator-contact").OperatorContact | null>;
  recoverOperatorOrder(actor: IndividualActor | null, storeId: string, key: string): Promise<IndividualOrder | null>;
  quote(cart: IndividualCart, actor?: IndividualActor | null): Promise<IndividualQuote>;
  /** Conditions verified in the reservation transaction for a new assisted purchase. */
  checkout(actor: IndividualActor | null, input: IndividualCheckout, expected?: { seller: string; expiresAt: number; account: string | null }): Promise<IndividualCheckoutResult>;
  /** Read the original customer attempt without contacting the payment provider. */
  customerAttempt?(actor: IndividualActor, storeId: string, key: string, orderId?: string): Promise<{ order: IndividualOrder; additionId?: string } | null>;
  orders(actor: IndividualActor | null, storeId?: string, customerStoreId?: string): Promise<IndividualOrder[]>;
  reconcile(actor: IndividualActor | null, orderId: string): Promise<IndividualCheckoutResult>;
  action(actor: IndividualActor | null, orderId: string, input: IndividualAction, customerOnly?: boolean, expectedRevision?: number): Promise<IndividualOrder>;
  notes(actor: IndividualActor | null, orderId: string, notes: string): Promise<IndividualOrder>;
  /** Owner only, through accepted inclusive. Quote and commit recheck status atomically in the service. */
  additionQuote(actor: IndividualActor | null, orderId: string, lines: IndividualLine[]): Promise<IndividualAdditionQuote>;
  /** Adds only new lines; preserves original fulfillment and benefits. Idempotent retries recover the original attempt, including uncertain responses, after preparation starts. New attempts require status awaiting_acceptance, awaiting_customer or accepted; unresolved payments block preparation. */
  additions(actor: IndividualActor | null, orderId: string, input: IndividualAdditionRequest, expected?: { seller: string; expiresAt: number }): Promise<IndividualCheckoutResult>;
  searchStoreAddresses(actor: IndividualActor | null, storeId: string, query: string): Promise<StoreAddressCandidate[]>;
  saveStore(actor: IndividualActor | null, store: IndividualStore, addressConfirmation?: string): Promise<IndividualStore>;
  invite(actor: IndividualActor | null, storeId: string, email: string): Promise<void>;
  /** Reconcile remote operations and acceptance/reservation deadlines, safe across restarts. */
  tick(): Promise<void>;
  /** Trusted durable execution for one order; never accepts a browser identity. */
  reconcileJob(orderId: string, attempt?: number): Promise<JobOutcome>;
}
export interface RiderOrderingService extends OrderingService {
  menu: MenuOperations;
  /** Server-only rider entry; generic action never grants rider privileges. */
  riderProgress(actor: IndividualActor | null, orderId: string, action: "dispatch" | "complete", collection?: import("@pizzaos/domain").OperatorCollection): Promise<IndividualOrder>;
}
export interface OrderingServiceOptions {
  /** Operational Sandbox has only a shared client host. Copy activation still requires a confirmed address. */
  operationalSandbox?: true;
  customerDocuments?: Pick<import("./customer-documents").CustomerDocumentStore, "read">;
  operationalRoadTimes?: (input: Pick<OperationalPlanningInput, "store" | "orders" | "riders" | "settings">) => Promise<OperationalRoadTime>;
  environment?: "test" | "production";
  demoImportSecret?: string;
  storeImages?: MenuImages;
  diagnostics?: Diagnostics;
  repository: OrderingRepository;
  payments: OrderingPayments;
  superadminEmails: string[];
  now?: () => Date;
  id?: () => string;
  reservationMs?: number;
  storeGeocoding?: StoreAddressGeocoder;
  /** Activates the weekly calendar for existing stores when serving operational traffic. */
  activateOrderCalendar?: boolean;
  requireCoordinateTime?: boolean;
  requireServiceCalendar?: boolean;
  demand?: import("./checkout-demand").Demand;
  checkoutRoads?: import("./checkout-roads").CheckoutRoads;
  /** Economic extension, evaluated within the canonical quote/checkout transaction. */
  priceQuote?: (state: OrderingState, cart: IndividualCart, quote: IndividualQuote, actor?: IndividualActor | null) => IndividualQuote;
  /** Evaluated under the canonical order write lock; absent means deny. */
  authorizeRiderProgress?: (state: OrderingState, actor: IndividualActor, order: IndividualOrder, action: "dispatch" | "complete") => boolean;
}
/** Structural compile-time compatibility with the browser port; no runtime dependency. */
export type IndividualBrowserPort = IndividualApi;
