import type { SitePlan, SitePlanId } from "./site-cms";
import type { AgreementEdition } from "./restaurant-onboarding";

export const proposalFields = [
  "restaurantName",
  "company",
  "vat",
  "taxCode",
  "legalAddress",
  "address",
  "firstName",
  "lastName",
  "phone",
  "billingEmail",
  "pec",
  "sdi"
] as const;
export type ProposalField = (typeof proposalFields)[number];
export type ProposalProfile = Record<ProposalField, string>;
export function emptyProposalProfile(): ProposalProfile {
  return {
    restaurantName: "",
    company: "",
    vat: "",
    taxCode: "",
    legalAddress: "",
    address: "",
    firstName: "",
    lastName: "",
    phone: "",
    billingEmail: "",
    pec: "",
    sdi: ""
  };
}
export type ProposalTerms = {
  plan: SitePlanId;
  monthly: number;
  activation: number;
  tax: string;
  free: number;
  unit: "days" | "months";
  start: string;
  discountMonths: number;
  discounted: number;
  method: "stripe" | "wire";
  request: "manual" | "acceptance" | "due";
  notes: string;
};
export type ProposalDraft = {
  recipient: string;
  storeId: string;
  profile: ProposalProfile;
  terms: ProposalTerms;
  message: string;
  expiry: string;
};
export type ProposalProof = {
  acceptedAt: string;
  capacity: "owner" | "representative";
  conditions: true;
  processing: true;
  privacyRead: true;
  offer: true;
  authority: true;
};
export type DeliveryResult = "sent" | "failed" | "uncertain";
export type ProposalView = {
  id: string;
  revision: number;
  recipient: string;
  terms: ProposalTerms;
  profile: ProposalProfile;
  expiry: string;
  edition: AgreementEdition;
  planName: string;
  benefits: string[];
  /** CMS categories in benefits order. Absent for proposals saved before grouping. */
  benefitCategories?: string[];
  proof?: ProposalProof;
  receiptDelivery?: DeliveryResult;
};
export type ProposalRecord = ProposalDraft &
  Omit<ProposalView, "edition"> & {
    applied?: boolean;
    canRequest?: boolean;
    pilot?: boolean;
    state: "draft" | "open" | "viewed" | "expired" | "revoked" | "accepted";
    url?: string;
    delivery?: DeliveryResult;
    edition?: AgreementEdition;
    verified?: { storeId: string; at: string; by: string };
    paymentDelivery?: DeliveryResult;
  };
export type ProposalSettings = {
  account: string;
  iban: string;
  bic: string;
  instructions: string;
  alertEmail: string;
  costLimit: number;
  spikePercent: number;
  sharePercent: number;
  inputPerMillion: number;
  outputPerMillion: number;
};
export type ProposalUsage = {
  storeId: string;
  month: string;
  day: string;
  action: string;
  input: number;
  output: number;
  missing: number;
};
export type ProposalDesk = {
  plans: SitePlan[];
  months: number;
  proposals: ProposalRecord[];
  contacts: { storeId: string; name: string; email: string; published: boolean; profile: Partial<ProposalProfile> }[];
  settings: ProposalSettings;
  settingsRevision: number;
  usage: ProposalUsage[];
};
export type ProposalCommand =
  | { action: "read" }
  | { action: "settings"; revision: number; settings: ProposalSettings }
  | ({ id: string; revision: number } & (
      | { action: "save"; draft: ProposalDraft }
      | { action: "issue" | "revoke" | "email" | "payment" | "receipt" }
      | { action: "verify"; storeId: string; checkedRegister: true }
    ));
export type ProposalPatch = Partial<Record<ProposalField, { expected: string; value: string }>>;
export type RecipientCommand = { token: string } & (
  | { action: "read" }
  | { action: "patch"; patch: ProposalPatch }
  | { action: "accept"; revision: number; statements: Omit<ProposalProof, "acceptedAt"> }
);
export type ProposalApi = (command: ProposalCommand, signal?: AbortSignal) => Promise<ProposalDesk>;
export type RecipientApi = (command: RecipientCommand, signal?: AbortSignal) => Promise<ProposalView>;

export function proposalCharge(terms: ProposalTerms, paidMonths: number) {
  return (
    (paidMonths < terms.discountMonths ? terms.discounted : terms.monthly) + (paidMonths === 0 ? terms.activation : 0)
  );
}
