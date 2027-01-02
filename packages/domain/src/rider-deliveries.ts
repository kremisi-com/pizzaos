import type { DispatchAssignment, IndividualActor, IndividualOrderStatus } from "./individual-ordering";

/** A rider membership does not grant store-operator permissions. */
export interface DeliveryRider {
  id: string;
  storeId: string;
  email: string;
  name: string;
  active: boolean;
  availabilityVersion?: string;
  unavailable?: boolean;
  returningFrom?: string;
  estimatedReturnAt?: string;
  dailyDeliveries?: { date: string; count: number };
}

export interface DeliveryAssignment extends DispatchAssignment {
  orderId: string;
}

export interface DeliveryDispatchOptions {
  status: IndividualOrderStatus;
  riders: { id: string; name: string }[];
  suggestedRiderId: string | null;
  assignment: DispatchAssignment | null;
}

export interface DeliveryDispatchOptionsApi {
  dispatchOptions(orderId: string, signal?: AbortSignal): Promise<DeliveryDispatchOptions>;
}

export interface DeliveryIssue {
  note: string;
  reportedAt: string;
}

/** Minimal view for an authenticated rider, never a complete financial order. */
export interface RiderDelivery {
  orderId: string;
  storeId: string;
  storeName: string;
  storeLocation: { latitude: number; longitude: number };
  status: "ready" | "out_for_delivery";
  /** Promised UTC instants from the original quote. Historical orders may lack the end. */
  slotStartsAt?: string;
  slotEndsAt?: string;
  address: { text: string; latitude: number; longitude: number };
  contact: { name: string; phone: string };
  notes: string;
  items: { name: string; quantity: number }[];
  cashDueCents: number;
  cashOnly?: true;
  collectionRevision?: number;
  issue: DeliveryIssue | null;
}

/** Store ids here are rider memberships, not operator store ids. */
export interface RiderSession {
  actor: IndividualActor | null;
  storeIds: string[];
}

export interface RiderLoad {
  storeName: string;
  storeId: string;
  riderId: string;
  version: string;
  availabilityVersion: string | null;
  unavailable: boolean;
  returningFrom: string | null;
  underway: boolean;
  orderIds: string[];
  wait: boolean;
}
export interface RiderAvailabilityChange {
  riderId: string;
  expectedVersion: string | null;
  change: "available" | "unavailable" | "return";
  expectedTrip: string | null;
}
export interface RiderDeparture {
  expectedVersion: string;
  requestId: string;
  orderIds: string[];
}

export interface RiderDeliveryApi {
  session(): Promise<RiderSession>;
  deliveries(): Promise<RiderDelivery[]>;
  push?: import("./order-push").OrderPushApi;
  load(storeId: string): Promise<RiderLoad>;
  availability(storeId: string, command: RiderAvailabilityChange): Promise<void>;
  startLoad(storeId: string, command: RiderDeparture): Promise<void>;
  complete(orderId: string, collection?: import("./individual-ordering").OperatorCollection): Promise<void>;
  reportFailure(orderId: string, note: string): Promise<void>;
}

export interface AdminDeliveryItem {
  orderId: string;
  riderId: string;
  issue: DeliveryIssue | null;
}

export interface DeliveryAdminApi {
  availability?(storeId: string, command: RiderAvailabilityChange): Promise<void>;
  riders(storeId: string): Promise<DeliveryRider[]>;
  inviteRider(storeId: string, email: string, name: string): Promise<DeliveryRider>;
  setRiderActive(storeId: string, riderId: string, active: boolean): Promise<DeliveryRider>;
  assignments(storeId: string): Promise<AdminDeliveryItem[]>;
  assign(orderId: string, riderId: string, expectedRevision: number): Promise<void>;
}
