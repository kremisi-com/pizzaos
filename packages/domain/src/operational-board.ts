import type { IndividualOrder } from "./individual-ordering";
import type { DeliveryVehicle } from "./delivery-tracking";

export type OperationalMode = "pickup" | "delivery";

export interface OperationalDepartment {
  id: string;
  name: string;
  capacityGroup: string;
  minutes: number;
  batchSize: number | null;
}

export interface OperationalRiderShift {
  riderId: string;
  vehicle: DeliveryVehicle;
}

export interface OperationalSettings {
  departments: OperationalDepartment[];
  defaultDepartmentId: string | null;
  categories: Record<string, string>;
  products: Record<string, string>;
  precedence: OperationalMode[];
  riders: OperationalRiderShift[];
  fallbackSpeedKmH: number;
}

export type OperationalSettingsPatch = {
  [K in keyof OperationalSettings]?: { expected: OperationalSettings[K]; value: OperationalSettings[K] };
};

export interface OperationalItem {
  id: string;
  productId: string;
  name: string;
  quantity: number;
  instructions: string[];
}

export interface OperationalWork {
  id: string;
  departmentId: string;
  departmentName: string;
  capacityGroup: string;
  minutes: number;
  items: OperationalItem[];
  state: "pending" | "started" | "ready";
  startedAt: string | null;
  readyAt: string | null;
  requestIds: string[];
}

export interface OperationalWorkView extends Omit<OperationalWork, "requestIds"> {
  capacityBlocked?: boolean;
  startAt: string | null;
  latestStartAt: string | null;
  estimatedReadyAt: string | null;
}

export interface OperationalBoardOrder {
  order: IndividualOrder;
  work: OperationalWorkView[];
  routingToken: string;
  usesRoadTimes?: boolean;
  suggestedSlotId?: string;
  targetAt: string | null;
  estimatedReadyAt: string | null;
  risk: "late" | "route_unavailable" | null;
}

export interface OperationalRun {
  id: string;
  riderId: string;
  riderName: string;
  orderIds: string[];
  departureAt: string;
  estimated: boolean;
  usesRoadTimes?: boolean;
  riderBusy?: boolean;
}

export interface OperationalBoard {
  serverTime: string;
  timeZone: string;
  version: string;
  orders: OperationalBoardOrder[];
  runs: OperationalRun[];
}

export interface OperationalSetup {
  settings: OperationalSettings;
  categories: { id: string; name: string }[];
  products: { id: string; name: string }[];
  riders: { id: string; name: string }[];
}

export interface OperationalWorkCommand {
  workId: string;
  action: "start" | "ready";
  expected: "pending" | "started";
  routingToken: string;
  requestId: string;
}

export interface OperationalDepartureCommand {
  runId: string;
  expectedVersion: string;
  requestId: string;
}

export interface OperationalRescheduleCommand {
  slotId: string;
  expectedRevision: number;
  requestId: string;
}

export interface OperationalBoardApi {
  board(storeId: string): Promise<OperationalBoard>;
  setup(storeId: string): Promise<OperationalSetup>;
  saveSettings(storeId: string, patch: OperationalSettingsPatch): Promise<OperationalSetup>;
  updateWork(storeId: string, orderId: string, command: OperationalWorkCommand): Promise<IndividualOrder>;
  depart(storeId: string, command: OperationalDepartureCommand): Promise<void>;
  reschedule(storeId: string, orderId: string, command: OperationalRescheduleCommand): Promise<IndividualOrder>;
}
