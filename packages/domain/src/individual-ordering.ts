import type {
  MenuComposition, MenuExtraOffer, MenuFoodInformation, MenuFoodIngredient, MenuOptionGroup, MenuSelection, PublishedMenu
} from "./menu-ordering";
import type { PromotionBreakdown, PromotionSelection } from "./promotions-loyalty";
import type { MenuSpecificOption } from "./menu-choice-types";

/** Durable pilot contracts. EUR amounts are integer cents, dates are UTC ISO strings. */
export interface IndividualActor { id: string; email: string; name: string; }
/** Conditional corrections for the exact submitted lines; never a stock reservation. */
export interface IndividualAvailabilityIssue {
  lineIndex: number;
  productId: string;
  name: string;
  requestedQuantity: number;
  availableQuantity: number;
  reason: "unavailable" | "quantity" | "shared_stock";
}
export interface IndividualAvailability {
  storeId: string;
  lines: IndividualLine[];
  issues: IndividualAvailabilityIssue[];
}
/** null means stock is not tracked; zero means explicitly exhausted. */
export interface IndividualIngredient {
  unit?: import("./measure").MeasureUnit;
  id: string; name: string; stock: number | null; productDose?: number | null; food?: MenuFoodInformation;
  preparation?: import("./ingredient-preparation").IngredientPreparation;
  /** Current warehouse extra configuration, projected into the public menu without publication.
   * order is a nonnegative integer; omitted positions follow configured positions, with ID as tie-breaker. */
  extra?: { enabled: boolean; priceCents: number | null; dose: number | null; order?: number };
}
export interface IndividualOption extends MenuSpecificOption {
  sandwich?: { sourceId: string };
  pizza?: import("./pizza-types").PizzaOptionIdentity;
  /** Public projection of recipe references and current availability. */
  ingredientIds?: string[];
}
export interface IndividualProduct {
  /** Available only in the individual catalogue of customers on the Goldenlist. */
  goldenOnly?: boolean;
  ingredientPreparation?: Record<string, import("./ingredient-preparation").IngredientPreparation>;
  /** Explicit behavior; absent only in catalogs saved before product types. */
  productType?: import("./product-type-contracts").ProductType;
  /** Shared catalog composition for Menu and Box. Included products are fixed, one unit each. */
  meal?: { steps: import("./product-type-contracts").MealStep[]; included?: { productId: string }[] };
  id: string; name: string; description: string; priceCents: number; available: boolean;
  /** null keeps the ingredient reference with untracked consumption; it does not block ordering. */
  allergens: string[]; ingredients: Record<string, number | null>; options: IndividualOption[];
  /** Whether menu cards show recipe ingredients; absent means visible. */
  showRecipeInMenu?: boolean;
  /** Public projection only: false permits use inside Box/Menu but prevents standalone purchase. */
  standaloneAvailable?: boolean;
  groups?: MenuOptionGroup[]; extraOffer?: MenuExtraOffer; pairingProductIds?: string[]; imageId?: string;
  food?: MenuFoodInformation;
  /** Public projection of exhaustion; manual unavailability remains separate. */
  soldOut?: boolean;
  sandwich?: import("./sandwich-types").SandwichProductIdentity;
  pizza?: import("./pizza-types").PizzaProductIdentity;
  /** Authoritative included topping recipes; omitted from public catalog responses. */
  pizzaRecipeSources?: { sourceId: string; ingredients: Record<string, number | null> }[];
  /** Public projection for menu presentation. Stock quantities and recipe units stay server-side. */
  foodIngredients?: MenuFoodIngredient[]; baseIngredientIds?: string[]; maxAvailable?: number;
}
export interface MenuDraft extends PublishedMenu {
  products: IndividualProduct[];
  pizzaCatalog?: import("./pizza-types").PizzaCatalog;
}

export interface MenuWorkspace {
  revision: number;
  published: MenuDraft;
  drafts: MenuDraft[];
}

export type MenuFieldValue = string | number | boolean | null | MenuFieldValue[] | { [key: string]: MenuFieldValue };

/** Object keys and stable collection IDs form a path. Missing expected/value means absent/delete. */
export interface PublishedMenuFieldChange {
  path: string[];
  expected?: MenuFieldValue;
  value?: MenuFieldValue;
  /** Reorder a collection by ID following any item additions and removals. */
  order?: true;
}

export interface PublishedMenuMutation {
  menuId: string;
  changes: PublishedMenuFieldChange[];
}

export interface MenuAdminApi {
  /** Authoritative impact, checked again atomically when publishing. */
  previewPublication?(storeId: string, revision: number, draftId: string): Promise<{ promotions: { id: string; title: string }[]; promotionRevision: string }>;
  updatePublishedSuggestions?(storeId: string, mutation: import("./published-product-suggestions").PublishedProductSuggestionsMutation): Promise<MenuWorkspace>;
  updatePublished?(storeId: string, mutation: PublishedMenuMutation): Promise<MenuWorkspace>;
  imageGeneration?: import("./menu-image-generation").MenuImageGenerationApi;
  workspace(storeId: string): Promise<MenuWorkspace>;
  saveDraft(storeId: string, revision: number, draft: MenuDraft): Promise<MenuWorkspace>;
  removeDraft(storeId: string, revision: number, draftId: string): Promise<MenuWorkspace>;
  publish(storeId: string, revision: number, draftId: string, promotionRevision?: string): Promise<MenuWorkspace>;
  uploadImage(storeId: string, image: File): Promise<{ id: string }>;
}

export interface IndividualSlot { id: string; startsAt: string; capacity: number; endsAt?: string; timeZone?: string; service?: "pickup" | "delivery"; }
export interface WeeklyOrderWindow { startMinute: number; endMinute: number; capacity: number; }
export interface WeeklyOrderDay { weekday: number; windows: WeeklyOrderWindow[]; }
export interface WeeklyOrderSchedule { revision: number; days: WeeklyOrderDay[]; services?: import("./service-calendar").ServiceCalendar; }

export function createDefaultWeeklyOrderSchedule(): WeeklyOrderSchedule {
  const startHours = [11, 12, 13, 14, 18, 19, 20, 21];
  return { revision: 0, days: Array.from({ length: 7 }, (_, index) => ({
    weekday: index + 1,
    windows: startHours.map(hour => ({ startMinute: hour * 60, endMinute: (hour + 1) * 60, capacity: 5 }))
  })) };
}
export type OutOfStockBehavior = "allow" | "disable" | "hide";

/** Optional plain-text information configured in the store profile for customers. */
export interface StorePublicInformation {
  notice?: string;
  websiteUrl?: string;
  facebookUrl?: string;
  instagramUrl?: string;
  allergenNotice?: string;
  services?: string;
  paymentMethods?: string;
}

/** Read-only projection of the weekly schedule; no operational capacity or revision. */
export interface StoreOpeningDay {
  weekday: number;
  windows: { startMinute: number; endMinute: number }[];
}

export interface StoreClientPalette {
  primary: string;
  secondary: string;
}

export interface IndividualStore {
  /** Omission on update preserves the saved information; {} clears it. */
  publicInformation?: StorePublicInformation;
  openingHours?: StoreOpeningDay[];
  /** Store identity image. Omission on update preserves it; null explicitly removes it. */
  logoImageId?: string | null;
  headerImageId?: string | null;
  /** Omission preserves presentation; null restores the default. */
  logoBackgroundColor?: string | null;
  /** Customer interface colors; omitted preserves, null restores PizzaOS. */
  clientPalette?: StoreClientPalette | null;
  logoCrop?: import("./store-logo").StoreLogoCrop | null;
  /** Store policy for ingredients at zero; absent means disable. */
  outOfStockBehavior?: OutOfStockBehavior;
  /** Opaque operator-only version. Required when saving an existing store. */
  configurationRevision?: string;
  orderingSubdomain?: string;
  /** Connected-account identifier for Stripe.js, exposed only by the customer catalog. */
  simulatedCard?: true;
  checkoutCard?: string | null;
  acceptsSatispay?: boolean;
  /** Omission preserves legacy platform checkout behavior. */
  acceptingCards?: boolean;
  /** Operator projection only, never a store permission. */
  cashOnly?: true;
  cashAllowed?: boolean;
  menu?: PublishedMenu;
  id: string; name: string; latitude: number; longitude: number; acceptingOrders: boolean;
  /** Confirmed store address, also visible to customers. */
  address?: string;
  /** IANA zone for store-local reporting and ordering; legacy pilot stores use Europe/Rome. */
  timeZone?: string;
  contactEmail?: string; contactPhone?: string;
  deliveryBands: { upToKm: number; feeCents: number; minimumCents: number }[];
  /** Operator-only snapshot, excluded from configuration writes. */
  reservedIngredients?: Record<string, number>;
  ingredients: IndividualIngredient[]; products: IndividualProduct[]; slots: IndividualSlot[];
  /** Operator-only settings. Omit when updating other settings. */
  /** Read-only checkout projection. No staffing or other customer data. */
  plannedWindows?: { flexible: IndividualSlot[]; discount: number };
  orderSchedule?: WeeklyOrderSchedule;
  /** Operator-only list of protected local dates, read-only. */
  protectedOrderDates?: string[];
}
export type IndividualLineKind = "product" | "pizza_taste" | "pizza_formula";
export interface IndividualLine { promotionActivationId?: string; kind?: IndividualLineKind; productId: string; quantity: number; optionIds: string[]; notes: string; selections?: MenuSelection[]; mealSelections?: import("./product-type-contracts").MealSelection[]; }
export interface IndividualDeliveryAddress { text: string; latitude: number; longitude: number; coordinatesAt?: number; }
/** Acquisition time is never renewed by copying a cart. Missing times on persisted rows are legacy. */
export function currentDeliveryCoordinates(at: unknown, now = Date.now()): boolean {
  return typeof at === "number" && Number.isSafeInteger(at) && at > 0 && at <= now && now - at < 14 * 86400000;
}
export const DELIVERY_ADDRESS_QUERY_MIN_LENGTH = 3;
export const DELIVERY_ADDRESS_QUERY_MAX_LENGTH = 200;
export type DeliveryAddressSuggestion =
  | { kind: "street"; text: string }
  | ({ kind: "address" } & IndividualDeliveryAddress);
export interface CartPriceChange {
  productId: string;
  name: string;
  previousUnitCents: number | null;
  currentUnitCents: number | null;
  lineIndex: number;
  participantId?: string;
  structural?: boolean;
}

export interface CartPriceView {
  revision: string;
  expiresAt: string | null;
  canExtend: boolean;
  reviewRequired: boolean;
  catalog?: IndividualStore;
  changes: CartPriceChange[];
  lineAmounts?: { lineIndex: number; participantId?: string; unitCents: number | null }[];
}

export interface CartPriceRequest {
  token: string;
  action: "read" | "start" | "extend" | "renew" | "review";
  lines: IndividualLine[];
  revision?: string;
  expectedUnitCents?: number;
  lineIndex?: number;
}

export interface IndividualCart {
  /** Private capability for this browser's store-specific price guarantee. */
  priceToken?: string;
  storeId: string; lines: IndividualLine[]; mode: "pickup" | "delivery"; slotId: string | null;
  /** Second window of a flexible pair; slotId identifies the first window. */
  flexibleSlotId?: string;
  /** Solo domicilio, massimo 500 caratteri. Omissione = nessuna istruzione nel carrello completo.
   * Null non valido. Le modifiche alle sole note non cambiano questo campo.
   * Salvato con l'ordine autorizzato e la sua revisione, mai nella rubrica.
   * Il rider riceve solo questo testo. Come le note, eliminato alla prima
   * pulizia dopo 168 ore dalla chiusura salvo contestazione. */
  deliveryInstructions?: string;
  notes: string; address?: IndividualDeliveryAddress;
  benefits?: PromotionSelection;
}
export interface IndividualDraft { version: 1; updatedAt: string; cart: IndividualCart; }
/** Card availability and connected account for the authoritative store. */
export interface IndividualQuote {
  recipeRevision?: string;
  editImpact?: { differenceCents: number; started: string[]; settlementRequired: boolean };
  operatorWarning?: { kitchen: boolean; riders: boolean; ovenUnits: number; alternativeAt?: string; delayMinutes?: number };
  /** Immutable load at publication time, independent of subsequent menu edits. */
  ovenUnits?: number;
  cashAllowed?: boolean;
  fingerprint: string; subtotalCents: number; deliveryCents: number; totalCents: number;
  planningAdvice?: { available: string[]; suggested: string[] };
  /** Server-calculated benefit on unpaid products after coupons and rewards. */
  flexibleDiscountCents?: number;
  flexiblePercent?: number;
  slotId: string; slotStartsAt: string; slotEndsAt?: string; slotTimeZone?: string;
  lines: { ovenProductIds?:string[]; productId: string; name: string; quantity: number; unitCents: number; optionIds: string[]; notes: string; composition?: MenuComposition; promotion?: { activationId: string; title: string; originalUnitCents: number; discountCents: number } }[];
  promotions?: PromotionBreakdown;
}
export type IndividualOrderStatus = "pending_payment" | "awaiting_acceptance" | "awaiting_customer" | "accepted" | "preparing" | "ready" | "out_for_delivery" | "completed" | "cancelled";
export type IndividualPaymentStatus = "requires_action" | "processing" | "failed" | "paid" | "cash_due" | "cash_paid" | "refund_pending" | "refunded" | "refund_failed";
export function planningFailure(error:unknown):IndividualQuote["planningAdvice"] {
  if(!error||typeof error!=="object"||!("code" in error)||error.code!=="slot_unavailable"||!("planningAdvice" in error))return;
  const advice=error.planningAdvice;
  if(!advice||typeof advice!=="object"||!("available" in advice)||!("suggested" in advice))return;
  const strings=(list:unknown):list is string[]=>Array.isArray(list)&&list.every(item=>typeof item==="string");
  if(strings(advice.available)&&strings(advice.suggested))return {available:advice.available,suggested:advice.suggested};
}

export interface IndividualAdditionQuote { fingerprint: string; deltaCents: number; quote: IndividualQuote; }
export interface IndividualAdditionRequest { lines: IndividualLine[]; fingerprint: string; idempotencyKey: string; }
/** Every increase is separately settled; no provider secrets are persisted. */
export interface IndividualAddition {
  id: string; lines: IndividualLine[]; quote: IndividualQuote; deltaCents: number;
  method: "card" | "cash"; payment: IndividualPaymentStatus; applied: boolean;
  providerIntentId: string | null; refundId: string | null; refundAttempt: number;
  /** Stripe account of the original attempt. Omitted for historical platform payments. */
  stripeAccount?: string;
  reservationExpiresAt: string | null; reservationReleased: boolean; createdAt: string;
}
export interface IndividualFulfillmentWindow {
  slotId: string;
  slotStartsAt: string;
  slotEndsAt?: string;
  slotTimeZone?: string;
}
export interface OperatorOrderPreview {
  edit?: { orderId: string; expectedRevision: number };
  cart: IndividualCart;
  surface: "board" | "orders";
}
export interface OperatorOrderInput extends OperatorOrderPreview {
  channel: "phone" | "counter" | "other" | "online";
  name?: string;
  phone?: string;
  collectedExternally?: boolean;
  confirmOverride?: boolean;
  confirmWork?: boolean;
  settledDifferenceCents?: number;
  fingerprint: string;
  idempotencyKey: string;
}
export interface IndividualOrder {
  /** Server-owned provenance, retained across store payment configuration changes. */
  simulatedCard?: true;
  externalReturn?: { actorId: string; amountCents: number; expectedRevision: number; returnedAt: string };
  operator?: { actorId: string; channel: OperatorOrderInput["channel"]; cashOnly?: true; confirmOverride?: true };
  /** Confirmed operational window after a reschedule. Original quote stays immutable. */
  fulfillmentWindow?: IndividualFulfillmentWindow;
  operationalWorkManaged?: boolean;
  settlement?: import("./order-settlement").OrderSettlementSummary;
  id: string; storeId: string; customerId: string; cart: IndividualCart; quote: IndividualQuote;
  contact: { name: string; email: string; phone: string }; status: IndividualOrderStatus;
  wallet?: "satispay"; payment: IndividualPaymentStatus; method: "card" | "cash" | "external"; notes: string;
  createdAt: string; submittedAt: string | null; acceptanceDeadline: string | null;
  reservationExpiresAt: string | null; reservationReleased: boolean;
  unavailableProductIds: string[]; providerIntentId: string | null; refundId: string | null;
  /** Stripe account of the original attempt. Omitted for historical platform payments. */
  stripeAccount?: string;
  refundAttempt: number; revision: number;
  additions?: IndividualAddition[];
}
/** The commitment used by operations and customer views. Older orders use the original quote. */
export function fulfillmentWindow(order: Pick<IndividualOrder, "quote" | "fulfillmentWindow">): IndividualFulfillmentWindow {
  return order.fulfillmentWindow ?? order.quote;
}
export interface IndividualCheckout {
  simulation?: "paid" | "declined";
  cart: IndividualCart; fingerprint: string; phone: string; wallet?: "satispay"; method: "card" | "cash";
  /** Reused for retries of identical input; never replaced after an uncertain result. */
  idempotencyKey: string;
}
export interface IndividualCheckoutResult {
  order: IndividualOrder;
  clientSecret?: string;
  /** Scope of the pending confirmation, including when it belongs to an addition. */
  stripeAccount?: string;
  authenticationRequired?: boolean;
}
export type IndividualOrderAction = "accept" | "wait_for_customer" | "cancel" | "prepare" | "ready" | "dispatch" | "complete" | "retry_refund";
export interface DispatchAssignment { riderId: string; assignedAt: string; }
export interface DeliveryDispatchAction {
  action: "dispatch";
  riderId: string | null;
  expectedAssignment: DispatchAssignment | null;
}
/** Only on completion of unpaid operator orders. No provider transaction. */
export interface OperatorCollection { method: "cash" | "external"; expectedRevision: number }
export type IndividualAction = DeliveryDispatchAction
  | { action: Exclude<IndividualOrderAction, "dispatch">; unavailableProductIds?: string[]; collection?: OperatorCollection; externalReturn?: { confirmed: true; amountCents: number; expectedRevision: number } };
/** Only verified store IDs may select a local notice. */
export function storePrivacyPath(storeId?: string) {
  return storeId === "verifica-online" ? "/privacy/la-pizza-speciale.pdf" : undefined;
}

export interface CustomerDocuments {
  termsVersion: string;
  privacyVersion: string;
  termsAccepted: boolean;
  privacyRead: boolean;
  registration: boolean;
}
export interface CustomerDocumentConfirmation {
  expectedCustomerId: string;
  termsVersion: string;
  privacyVersion: string;
  termsAccepted?: true;
  privacyRead?: true;
}
export interface IndividualSession { documents?: CustomerDocuments; actor: IndividualActor | null; superadmin: boolean; storeIds: string[]; }
export interface StoreAddressCandidate { address: string; confirmation: string; }
export interface StoreAddressApi {
  searchStoreAddresses(storeId: string, query: string): Promise<StoreAddressCandidate[]>;
}
/** Public error payload, shared by HTTP and direct service callers. */
export type IndividualErrorCode = "documents_required" | "unauthorized" | "forbidden" | "not_found" | "invalid_input" | "product_unavailable" | "customization_changed" | "inventory_changed" | "slot_unavailable" | "price_changed" | "outside_delivery_area" | "minimum_not_met" | "idempotency_conflict" | "payment_unresolved" | "ordering_suspended" | "payment_method_unavailable" | "online_payment_required" | "invalid_transition" | "service_unavailable" | "internal_error" | "revision_conflict" | "coupon_unavailable" | "coupon_limit_reached" | "loyalty_insufficient" | "loyalty_unavailable";
export interface IndividualApi {
  cartPrices?(storeId: string, request: CartPriceRequest): Promise<CartPriceView>;
  session(): Promise<IndividualSession>;
  confirmDocuments?(input: CustomerDocumentConfirmation): Promise<CustomerDocuments>;
  stores(): Promise<IndividualStore[]>;
  catalog(storeId: string): Promise<IndividualStore>;
  publicCatalog?(storeId: string): Promise<IndividualStore>;
  searchDeliveryAddresses?(storeId: string, query: string, signal?: AbortSignal): Promise<DeliveryAddressSuggestion[]>;
  /** Resolves a device position to a complete delivery address, or null when no civic address is available. */
  locateDeliveryAddress?(storeId: string, coordinates: Pick<IndividualDeliveryAddress, "latitude" | "longitude">, signal?: AbortSignal): Promise<IndividualDeliveryAddress | null>;
  quote(cart: IndividualCart): Promise<IndividualQuote>;
  checkout(input: IndividualCheckout): Promise<IndividualCheckoutResult>;
  orders(storeId?: string): Promise<IndividualOrder[]>;
  reconcile(orderId: string): Promise<IndividualCheckoutResult>;
  action(orderId: string, input: IndividualAction): Promise<IndividualOrder>;
  notes(orderId: string, notes: string): Promise<IndividualOrder>;
  additionQuote?(orderId: string, lines: IndividualLine[]): Promise<IndividualAdditionQuote>;
  additions?(orderId: string, input: IndividualAdditionRequest): Promise<IndividualCheckoutResult>;
  saveStore(store: IndividualStore, addressConfirmation?: string): Promise<IndividualStore>;
  invite(storeId: string, email: string): Promise<void>;
}
