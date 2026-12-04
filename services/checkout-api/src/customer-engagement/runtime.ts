import type { CustomerEngagementService } from "./contract";
import { registeredCustomerEngagementExecutor, registerCustomerEngagementExecutor } from "./registry";

let initializing: Promise<CustomerEngagementService> | undefined;
export async function customerEngagementExecutor(): Promise<CustomerEngagementService> {
  const registered = registeredCustomerEngagementExecutor();
  if (registered) return registered;
  initializing ??= import("../execution-runtime").then(async ({ createExecutionRuntime }) => {
    const runtime = await createExecutionRuntime();
    return runtime.engagement;
  });
  try { const service = await initializing; registerCustomerEngagementExecutor(service); return service; } catch { initializing = undefined; throw new Error("Esecutore marketing non disponibile."); }
}
