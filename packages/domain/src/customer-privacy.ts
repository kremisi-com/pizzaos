export type PrivacyIntent = {
  requestId: string;
  expectedCustomerId: string;
  /** null explicitly selects the account. Omission is invalid. */
  storeId: string | null;
} & ({ kind: "assistance" } | {
  kind: "erase";
  confirmScope: "account" | "store";
  forfeitPointsAndCoupons: true;
});

export interface PrivacyReceipt {
  id: string;
  /** Equivalent request keys for lost-response reconciliation on the owner's read. */
  aliases?: string[];
  storeId: string | null;
  kind: PrivacyIntent["kind"];
  status: "queued" | "waiting" | "review" | "done";
  createdAt: string;
}

export interface PrivacyExport {
  customerId: string;
  data: Record<string, unknown>;
  requests: PrivacyReceipt[];
}

export interface CustomerPrivacyApi {
  read(expectedCustomerId: string): Promise<PrivacyExport>;
  submit(input: PrivacyIntent): Promise<PrivacyReceipt>;
}

export interface PrivacyCase extends PrivacyReceipt {
  email: string;
  reason: "assistance" | "hold" | "role" | "dependency" | "renewal";
}
export type PrivacyQueue = (signal: AbortSignal, close?: { id: string; expected: "review" }) => Promise<PrivacyCase[]>;
