# Contratti pubblici server

Entry point: services/checkout-api/src/customer-engagement/review-requests/index.ts.

```ts
import type { CustomerReviewRequestConfiguration, CustomerReviewRequestMutation, IndividualActor } from "@pizzaos/domain";
import type { EngagementRepository } from "../repository";
import type { CustomerCampaignSender, CustomerDirectory } from "../contract";
export interface ReviewOrderCompletion {
  orderId: string; storeId: string; customerId: string;
  customerName: string; storeName: string; timeZone: string; completedAt: string;
}
export interface ReviewRequestOptions {
  repository: EngagementRepository; directory: CustomerDirectory;
  sender: CustomerCampaignSender;
  admit(storeId: string, requestId: string, at: string): Promise<void>;
  now?: () => Date;
}
export interface ReviewRequestService {
  configuration(actor: IndividualActor | null, storeId: string): Promise<CustomerReviewRequestConfiguration>;
  saveConfiguration(actor: IndividualActor | null, storeId: string, input: CustomerReviewRequestMutation): Promise<CustomerReviewRequestConfiguration>;
  // Trusted completed-order notification; caller owns transaction with the order.
  completed(input: ReviewOrderCompletion): Promise<boolean>;
  // RequestId opaque from admit. Returns next wake or null if terminal/missing/stale.
  dispatch(storeId: string, requestId: string): Promise<string | null>;
}
export declare function createReviewRequestService(options: ReviewRequestOptions): ReviewRequestService;
// Computes next calendar day's local 10:00 (not +24h, DST safe).
export declare function nextReviewRequestAt(completedAt: string, timeZone: string): string;
```

Reuse createMemoryEngagementRepository, createPostgresEngagementRepository and existing preference records. Tests can set consent through repository.transact('preferences', JSON.stringify([storeId,customerId]), {storeId,customerId,preferences:{email:true,push:false}}, ()=>undefined). Public API does not expose private rows. Capture requestId and at through injected admit. Sender only email channel. Directory.authorize controls permissions and directory.customer resolves current email, with no send if identity missing. Errors OrderingError code unauthorized/forbidden/invalid_input/revision_conflict. GET/PATCH /v1/pilot/stores/:id/review-request implements these methods; no extra fields/query accepted. save result is canonical; retry already applied is harmless, independent fields preserve current values.

The order-transaction adapter exports createReviewRequestOrderHook({admit}) returning async(connection, {before,after,now}) => Promise<void>. It detects only existing orders that transition from a non-completed status to completed; caller supplies same PoolClient as order transaction. Rows in before absent are not historical backfill and must not schedule already terminal imported rows.
