export const DELIVERY_VEHICLES = ["car", "scooter", "bike"] as const;
export type DeliveryVehicle = typeof DELIVERY_VEHICLES[number];

export interface RiderTrackingState {
  version: string | null;
  active: { orderId: string; vehicle: DeliveryVehicle; sequence: number } | null;
}

export type SelectDeliveryTracking = { expectedVersion: string | null; version: string } & (
  { orderId: string; vehicle: DeliveryVehicle } | { orderId: null }
);

export interface RiderPositionSample {
  version: string;
  sequence: number;
  latitude: number;
  longitude: number;
  accuracy: number;
}

export interface RiderTrackingApi {
  current(): Promise<RiderTrackingState>;
  select(input: SelectDeliveryTracking): Promise<RiderTrackingState>;
  publish(sample: RiderPositionSample): Promise<void>;
}

export interface CustomerDeliveryTracking {
  position: {
    latitude: number;
    longitude: number;
    receivedAt: string;
    remainingMs: number;
    vehicle: DeliveryVehicle;
  } | null;
}

export interface CustomerDeliveryTrackingApi {
  read(orderId: string, signal?: AbortSignal): Promise<CustomerDeliveryTracking>;
}
