import { createHash } from "node:crypto";
import type { CustomerOfMonthConfiguration, CustomerOfMonthResult } from "@pizzaos/domain";

export type MonthlyChannel = "email" | "push";

export interface MonthlyCandidate {
  customerId: string;
  points: number;
  orders: number;
  reachedAt: string;
  email: boolean;
  push: boolean;
}

export interface MonthlyPeriod {
  month: string;
  from: string;
  until: string;
}

export interface MonthlyConfigurationDocument {
  storeId: string;
  configuration: CustomerOfMonthConfiguration;
  firstMonth: string | null;
  generation: number;
}

export interface MonthlyEvaluation extends MonthlyPeriod {
  configuration: CustomerOfMonthConfiguration;
  generation: number;
}

export interface MonthlyNotification {
  title: string;
  body: string;
  expiresAt: string;
  attempted: MonthlyChannel[];
  key: string | null;
  claimUntil: string | null;
}

export interface MonthlyAwardDocument extends CustomerOfMonthResult {
  id: string;
  storeId: string;
  delivery: MonthlyNotification | null;
}

export interface MonthlyOrderingContext {
  candidates: MonthlyCandidate[];
  complete: boolean;
  result?: MonthlyAwardDocument;
}

export interface CustomerOfMonthGateway {
  candidates(storeId: string, period: MonthlyPeriod): Promise<MonthlyCandidate[]>;
  award(input: {
    storeId: string; period: MonthlyEvaluation; candidates: MonthlyCandidate[];
    winner: { candidate: MonthlyCandidate; channel: MonthlyChannel } | null; at: Date; timeZone: string;
  }): Promise<void>;
}

export const monthlyConfigurationKind = "customer-of-month-config";
export const monthlyAwardKind = "customer-of-month-award";

export function monthlyConfiguration(storeId: string): MonthlyConfigurationDocument {
  return {
    storeId, firstMonth: null, generation: 0,
    configuration: { enabled: false, reward: null, title: "", body: "", validityDays: 14, sendTime: "10:00" }
  };
}

export function monthlyAwardId(storeId: string, month: string): string {
  return `monthly-${createHash("sha256").update(JSON.stringify([storeId, month])).digest("hex")}`;
}
