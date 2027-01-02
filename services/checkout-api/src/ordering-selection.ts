import type { IndividualCart } from "@pizzaos/domain";
import type { MonthlyEvaluation, MonthlyOrderingContext, MonthlyPeriod } from "./customer-engagement/customer-of-month-model";

/** Server-only selection of entities; absence never means "load the whole system". */
export interface OrderingRequestSelection {
  collection: "idempotency" | "additionIdempotency" | "groupAdditionRefundRequests" | "groupJoins" | "groupTransfers" | "groupTransitions" | "groupRefundRequests" | "demoMenuReceipts" | "inventoryReceipts" | "storeCopyReceipts" | "cartPriceWindows";
  key: string;
}
export interface OrderingCreatedEntity {
  collection: "orders" | "groups" | "additions" | "participants" | "payments";
  id: string;
  ownerId?: string;
}
export interface OrderingReservationPlan {
  configurationRevision: string;
  priceProtected?: boolean;
  ingredientIds: readonly string[];
  slotIds: readonly string[];
  reservationOwnerIds?: readonly string[];
  couponIds?: readonly string[];
  walletCustomerId?: string;
}
interface SelectionIdentity {
  offerActivationIds?: readonly string[];
  /** Domain clock snapshot for calendar/rate/queue selection, independent of host time. */
  at?: string;
  actorId?: string;
  actorEmail?: string;
  /** Canonical actor:<id>/guest:<capability digest> keys, never raw capability values. */
  principals?: readonly string[];
  requests?: readonly OrderingRequestSelection[];
  creates?: readonly OrderingCreatedEntity[];
  plan?: OrderingReservationPlan;
}
export type OrderingSelection = SelectionIdentity & (
  | { kind: "customer-of-month"; operation: "rank"; storeId: string; period: MonthlyPeriod }
  | { kind: "customer-of-month"; operation: "award"; storeId: string; period: MonthlyEvaluation; customerId?: string }
  | { kind: "classification"; operation: "read" | "write"; storeId: string; targetCustomerId?: string }
  | { kind: "store-offers"; operation: "read" | "write" | "activate"; storeId: string; activationId?: string; groupId?: string; offerAwardList?: true }
  | { kind: "identity"; operation: "withdrawal-stores"; customerId: string; assignedStore?: string }
  | { kind: "identity"; operation: "session"; superadmin?: boolean }
  | { kind: "preferences"; operation: "read" | "save"; customerId: string }
  | { kind: "customer-membership"; requireRegisteredCustomer?: boolean; operation: "plans" | "save-plan" | "publish" | "current" | "purchase" | "reconcile" | "cancel" | "memberships" | "refund"; storeId: string; customerId?: string }
  | { kind: "site"; operation: "lookup"; subdomain: string }
  | { kind: "stores"; operation: "catalogs" | "boundaries"; storeIds?: readonly string[] }
  | { kind: "store"; operation: "catalog" | "menu-read" | "workspace" | "save" | "save-draft" | "remove-draft" | "publish" | "update-published" | "update-suggestions" | "ingredient-preview" | "ingredient-remove" | "access" | "image" | "image-upload" | "invite" | "site-visibility" | "cash-orders" | "duplicate"; sourceStoreId?: string; storeId: string; ingredientId?: string; sandboxActivation?: true; restaurantOnboarding?: "provision" | "publish"; agreementApproval?: import("@pizzaos/domain").AgreementApproval }
  | { kind: "pricing"; operation: "quote" | "preflight" | "cart-prices"; orderId?: string; storeId: string; cart?: IndividualCart; groupId?: string }
  | { kind: "checkout"; operation: "lookup" | "reserve"; orderId?: string; storeId: string; cart?: IndividualCart; groupId?: string }
  | { kind: "order"; operation: "read" | "authorize" | "notes" | "transition" | "reconcile" | "addition-quote" | "addition" | "refund"; orderId: string; additionId?: string; action?: string; dispatchRiderIds?: readonly string[]; providerIds?: readonly string[] }
  | { kind: "operational-board"; operation: "read" | "setup" | "settings" | "work" | "depart" | "reschedule"; storeId: string; orderId?: string; slotId?: string }
  | { kind: "orders"; operation: "history"; storeId?: string; customerStoreId?: string }
  | { kind: "group-context"; operation: "context" | "assert-individual" | "create" | "join" | "transfer" | "leave" | "link"; storeId: string; groupId?: string; networkKey?: string; creationKey?: string }
  | { kind: "group"; operation: "tenant" | "read" | "edit" | "rename" | "join" | "transfer" | "leave" | "cancel" | "close" | "quote" | "pay-share" | "checkout" | "recover" | "refund" | "settlement" | "reconcile" | "prices"; groupId: string; orderId?: string; paymentId?: string; paymentRequestKey?: string; networkKey?: string; providerIds?: readonly string[] }
  | { kind: "groups"; operation: "operations"; storeId: string }
  | { kind: "promotions"; operation: "configuration" | "save-program" | "save-coupon" | "wallet" | "completions" | "automatic-coupon"; storeId: string; customerId?: string; couponId?: string; couponCode?: string; marketingChannel?: "email" | "push"; profiling?: boolean; birthday?: string }
  | { kind: "email"; operation: "claim" | "finalize" | "status"; orderId: string; recipientHash: string; messageId?: string }
  | { kind: "email-list"; operation: "overview"; storeId: string }
  | { kind: "push"; operation: "configuration" | "subscribe" | "unsubscribe" | "deactivate-session" | "claim" | "finalize"; storeId?: string; customerId?: string; sessionId?: string; origin?: string; endpointHash?: string; subscriptionId?: string; messageId?: string }
  | { kind: "delivery"; operation: "session" | "deliveries" | "riders" | "invite" | "activate" | "assignments" | "dispatch-options" | "assign" | "failure"; storeId?: string; orderId?: string; riderId?: string; riderEmail?: string }
  | { kind: "analytics"; operation: "report"; storeId: string; from?: string; through?: string }
  | { kind: "provider"; operation: "lookup"; providerId?: string; referencedId?: string }
  | { kind: "maintenance"; operation: "order-targets" | "group-targets" | "email-targets" | "group-cleanup" | "bootstrap" | "import" | "cleanup"; storeId?: string }
);

export interface OrderingSlotOccupation {
  slotId: string;
  startsAt: string;
  endsAt?: string;
  count: number;
  activeCount: number;
}
export interface OrderingAvailability {
  planningOrders?: readonly import("@pizzaos/domain").IndividualOrder[];
  planningAssignments?: Record<string,string>;
  planningRiders?: readonly string[];
  storeId: string;
  ingredientIds: ReadonlySet<string>;
  slotIds: ReadonlySet<string>;
  /** Complete counter query range: an absent new occurrence inside it is known to have count zero. */
  coveredSlotRange?: { from: string; through: string };
  reservedIngredients: Readonly<Record<string, number>>;
  ownReservations: Readonly<Record<string, Readonly<Record<string, number>>>>;
  slotOccupancy: Readonly<Record<string, number>>;
  occupiedSlots: readonly OrderingSlotOccupation[];
}
export interface OrderingCouponUsage {
  reserved: number;
  consumed: number;
  personalReserved: number;
  personalConsumed: number;
}
export interface OrderingBenefitContext {
  erasurePending?: boolean;
  storeId: string;
  customerId?: string;
  couponUsage: Readonly<Record<string, OrderingCouponUsage>>;
  wallets: Readonly<Record<string, { balancePoints: number; heldPoints: number }>>;
}
export interface OrderingQueueContext {
  kind: "email" | "push";
  id: string;
  headId: string | null;
  pendingCount: number;
  nextPosition: number;
  membershipGeneration: number;
  orderId?: string;
  recipientHash?: string;
  subscriptionId?: string;
  nextAttemptAt?: string | null;
  leaseUntil?: string | null;
  active?: boolean;
}
export interface RestaurantOrderAccess {
  billingAllowedUntil?: number;
  published: boolean;
  open: boolean;
  stripeAccount: string | null;
  card: boolean;
}
/** Materialized local facts. Callers must never infer absence outside the loaded sets. */
export interface OrderingContext {
  registrationPending?: boolean;
  storeCopyImages?: { sourceId: string; targetId: string }[];
  staffingOwner?: boolean;
  monthlyAward?: MonthlyOrderingContext;
  readonly classificationCustomerLinked?: boolean;
  selection: OrderingSelection;
  simulatedCardStores?: ReadonlySet<string>;
  paymentsDisabled?: boolean;
  ordersSuspended?: boolean;
  cashOnly?: boolean;
  cashActivationAllowed?: boolean;
  restaurantAccess?: Readonly<Record<string, RestaurantOrderAccess>>;
  loadedOrderIds: ReadonlySet<string>;
  loadedGroupIds: ReadonlySet<string>;
  createdOrderIds: ReadonlySet<string>;
  createdGroupIds: ReadonlySet<string>;
  availability?: OrderingAvailability;
  availabilityByStore?: Readonly<Record<string, OrderingAvailability>>;
  benefits?: OrderingBenefitContext;
  benefitsByStore?: Readonly<Record<string, OrderingBenefitContext>>;
  pendingCheckoutOrderIds?: readonly string[];
  pendingIndividualCheckoutOrderIds?: readonly string[];
  activeGroupIds?: readonly string[];
  queues?: Readonly<Record<string, OrderingQueueContext>>;
}

export function orderingSelectionError(): Error & { code: "service_unavailable"; statusCode: 503 } {
  return Object.assign(new Error("Contesto transazionale incompleto."), { code: "service_unavailable" as const, statusCode: 503 as const });
}

/** Removing the final pending line can make a delivery ready in the checkout transaction. */
export function mayFinishDelivery(selection: OrderingSelection): boolean {
  return selection.kind === "order" && selection.action === "ready" ||
    selection.kind === "checkout" && selection.operation === "reserve" && !!selection.orderId && selection.cart?.mode === "delivery";
}
