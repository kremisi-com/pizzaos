import type { DispatchAssignment, IndividualActor, IndividualOrderStatus } from "./individual-ordering";

/** A rider membership does not grant store-operator permissions. */
export interface DeliveryRider {
  id: string;
  storeId: string;
  email: string;
  name: string;
  active: boolean;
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
  collectionRevision?: number;
  issue: DeliveryIssue | null;
}

/** Store ids here are rider memberships, not operator store ids. */
export interface RiderSession {
  actor: IndividualActor | null;
  storeIds: string[];
}

export interface RiderDeliveryApi {
  session(): Promise<RiderSession>;
  deliveries(): Promise<RiderDelivery[]>;
  dispatch(orderId: string): Promise<void>;
  complete(orderId: string, collection?: import("./individual-ordering").OperatorCollection): Promise<void>;
  reportFailure(orderId: string, note: string): Promise<void>;
}

export interface AdminDeliveryItem {
  orderId: string;
  riderId: string;
  issue: DeliveryIssue | null;
}

export interface DeliveryAdminApi {
  riders(storeId: string): Promise<DeliveryRider[]>;
  inviteRider(storeId: string, email: string, name: string): Promise<DeliveryRider>;
  setRiderActive(storeId: string, riderId: string, active: boolean): Promise<DeliveryRider>;
  assignments(storeId: string): Promise<AdminDeliveryItem[]>;
  assign(orderId: string, riderId: string): Promise<void>;
}
