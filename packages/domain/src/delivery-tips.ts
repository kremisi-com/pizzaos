export const TIP_QUICK_AMOUNTS = [100, 200, 500] as const;
export const TIP_MIN_CENTS = 100;
export const TIP_MAX_CENTS = 2000;
export const TIP_RECIPIENTS = ["rider", "store", "both"] as const;
export type TipRecipient = (typeof TIP_RECIPIENTS)[number];

export interface TipAllocation { riderCents: number; storeCents: number; }

export function tipAllocation(amountCents: number, recipient: TipRecipient): TipAllocation | null {
  if (!Number.isInteger(amountCents) || amountCents < TIP_MIN_CENTS || amountCents > TIP_MAX_CENTS
    || !TIP_RECIPIENTS.includes(recipient)) return null;
  const riderCents = recipient === "both" ? Math.ceil(amountCents / 2) : recipient === "rider" ? amountCents : 0;
  return { riderCents, storeCents: amountCents - riderCents };
}

export interface DeliveryTip extends TipAllocation {
  id: string;
  amountCents: number;
  recipient: TipRecipient;
  status: "pending" | "action" | "processing" | "paid";
  adjustment: "refunded" | "partial_refund" | "disputed" | "dispute_lost" | null;
  paidAt: string | null;
}

export interface TipView { recipients: TipRecipient[]; tip: DeliveryTip | null; }
export interface TipSelection { amountCents: number; recipient: TipRecipient; }
export interface TipPayment {
  view: TipView;
  payment?: { clientSecret: string; stripeAccount: string; authenticationRequired?: boolean };
}

export interface AdminTip extends DeliveryTip {
  orderId: string;
  riderId: string | null;
  riderName: string | null;
  revision: number;
  settlement: { at: string; by: string } | null;
}

export const TIP_LEDGER_STATUSES = ["due", "settled", "review", "store", "refunded"] as const;
export interface TipLedgerFilters {
  riderId?: string;
  status?: (typeof TIP_LEDGER_STATUSES)[number];
  cursor?: string;
}

export interface TipLedger { enabled: boolean; tips: AdminTip[]; nextCursor: string | null; riders: { id: string; name: string }[]; }

export interface CustomerTipApi {
  read(orderId: string): Promise<TipView>;
  start(orderId: string, input: TipSelection): Promise<TipPayment>;
  reconcile(orderId: string): Promise<TipPayment>;
  cancel(orderId: string, tipId: string): Promise<TipPayment>;
}
export interface TipLedgerApi {
  list(storeId: string, filters?: TipLedgerFilters): Promise<TipLedger>;
  read(storeId: string, tipId: string): Promise<AdminTip>;
  settle(storeId: string, tipId: string, expectedRevision: number): Promise<AdminTip>;
}
