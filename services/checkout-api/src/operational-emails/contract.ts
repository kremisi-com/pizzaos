import type { IndividualActor, OperationalEmailOverview } from "@pizzaos/domain";
import type { JobOutcome } from "../jobs/contract";

export interface OperationalEmailMessage { to: string; from: string; messageId: string; subject: string; text: string; attachments?:{filename:string;content:string;contentType:string}[]; }
export interface OperationalEmailSender { send(message: OperationalEmailMessage): Promise<void>; close?(): void | Promise<void>; }
export interface OperationalEmailOptions {
  /** Dynamic platform policy checked immediately before delivery; auth email is independent. */
  allowRecipient?(recipient: string): Promise<boolean>;
  mode?: "test" | "test_open" | "live"; environment?: "test" | "production"; testRecipients?: string[]; from?: string; sender?: OperationalEmailSender;
  leaseMs?: number; retryBaseMs?: number; maxRetryMs?: number; batchSize?: number;
}
export interface OperationalEmailService {
  list(actor: IndividualActor | null, storeId: string): Promise<OperationalEmailOverview>;
  dispatch(): Promise<{ sent: number; failed: number; blocked: number }>;
  dispatchFor(orderId: string, recipientHash: string): Promise<JobOutcome>;
}
