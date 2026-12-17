import type { IndividualOrder } from "./individual-ordering";
import type { DeliveryVehicle } from "./delivery-tracking";

export type OperationalMode = "pickup" | "delivery";

export interface OperationalDepartment {
  /** Production department backed by the ovens configured in the store profile. */
  oven?: boolean;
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

export interface PlanningShift { riderId: string; from: number; until: number }
export type Meal = "lunch" | "dinner";
export interface Staffing {
  cooks: number;
  riders: number;
}
export interface MealOverride extends Partial<Staffing> {
  bands?: (Staffing & { from: number; until: number })[];
}

export interface PlanningDay {
  /** Date with only meal adjustments, all other fields follow the weekly day. */
  inheritWeek?: true;
  /** Missing fields inherit the corresponding service default. */
  meals?: Partial<Record<Meal, MealOverride>>;
  cooks: number;
  shifts: PlanningShift[];
  unavailable: string[];
  delay: number;
  external: { at: number; quantity: number }[];
}
export type MealStaffing = Record<Meal, Staffing> & {
  /** Local minute at which dinner begins. */
  split: number;
  vehicle: DeliveryVehicle;
};
export interface DeliveryPlanning {
  /** Optional until explicitly configured. Anonymous capacity never identifies a rider. */
  staffing?: MealStaffing;
  /** Preferred lead for pickups. Fall back to the promised time if necessary. */
  pickupLead?: number;
  enabled: boolean;
  normal: number;
  flexible: number;
  step: number;
  discount: number;
  bag: number;
  stop: number;
  age: number;
  maxStops: number;
  prep: number;
  margin: number;
}
export function defaultDeliveryPlanning(): DeliveryPlanning {
  return { enabled: false, pickupLead: 5, normal: 30, flexible: 60, step: 15, discount: 3, bag: 8,
    stop: 3, age: 25, maxStops: 2, prep: 5, margin: 10 };
}
export function emptyPlanningDay(): PlanningDay {
  return { cooks: 1, shifts: [], unavailable: [], delay: 0, external: [] };
}
export interface OperationalSettings {
  planning?: DeliveryPlanning;
  /** Monday first, minutes on local civil day. */
  week?: PlanningDay[];
  exceptions?: Record<string, PlanningDay>;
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

export interface StaffingProposalConfirmation {
  expected: { settings: OperationalSettings; orderSchedule: import("./individual-ordering").WeeklyOrderSchedule };
  changes: { date: string; meal: Meal; riders: number }[];
  confirmed: true;
}
export interface OperationalSetup {
  canConfirmStaffing?: boolean;
  /** Read-only opening hours, owned by the store profile. */
  orderSchedule?: import("./individual-ordering").WeeklyOrderSchedule;
  demand?: {weekday:number;hour:number;service:string;requests:number;converted:number;alternatives:number;offers:number;excluded:number;failed:number;pending:number;expected:number|null}[];
  settings: OperationalSettings;
  categories: { id: string; name: string }[];
  products: { id: string; name: string; sandwichOven?:boolean; categoryIds?:string[] }[];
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
