import type { CustomerEngagementService } from "./contract";

let registered: CustomerEngagementService | undefined;
/** Composition registers the executor without importing Workflow bootstrap internals. */
export function registerCustomerEngagementExecutor(service: CustomerEngagementService): void { registered = service; }
export function registeredCustomerEngagementExecutor(): CustomerEngagementService | undefined { return registered; }
