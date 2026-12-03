import type { DurableAdmission } from "./jobs/contract";
import { createWorkflowAdmission } from "./jobs/workflow-admission";

/** Configure only an explicitly selected World; an env-pull OIDC token is never substituted. */
export async function prepareMaintenanceWorkflowAdmission(env: Record<string, string | undefined> = process.env): Promise<DurableAdmission> {
  const database = env.DATABASE_URL ? new URL(env.DATABASE_URL) : undefined;
  if (env.PIZZAOS_ENVIRONMENT !== "test" || !database || !["/pizzaos_test", "/pizzaos_individual_test"].includes(database.pathname)) {
    throw new Error("Il recupero richiede un database test esplicito.");
  }
  if (env.WORKFLOW_TARGET_WORLD === "local") {
    const origin = env.WORKFLOW_LOCAL_BASE_URL ? new URL(env.WORKFLOW_LOCAL_BASE_URL) : undefined;
    if (!["localhost", "127.0.0.1", "[::1]"].includes(database.hostname) || !origin || origin.protocol !== "http:"
      || !["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname) || origin.username || origin.password
      || origin.pathname !== "/" || origin.search || origin.hash) throw new Error("Il World locale richiede database loopback e server Workflow attivo.");
  } else {
    const token = env.WORKFLOW_VERCEL_AUTH_TOKEN;
    const teamId = env.WORKFLOW_VERCEL_TEAM;
    const projectId = env.WORKFLOW_VERCEL_PROJECT;
    const environment = env.WORKFLOW_VERCEL_ENV;
    if (!token || !teamId || !projectId || !environment || !env.VERCEL_DEPLOYMENT_ID) throw new Error("Configura token, team, progetto, ambiente e deployment Workflow espliciti.");
    const { createWorld } = await import("@workflow/world-vercel");
    const { setWorld } = await import("workflow/runtime");
    setWorld(createWorld({ token, projectConfig: { teamId, projectId, environment } }));
  }
  return createWorkflowAdmission();
}

/** Catalog-only maintenance needs no provider admission unless it actually introduces future work. */
export function createMaintenanceWorkflowAdmission(env: Record<string, string | undefined> = process.env): DurableAdmission {
  let preparing: Promise<DurableAdmission> | undefined;
  return { async admit(attemptId, visibilityDeadline) {
    preparing ??= prepareMaintenanceWorkflowAdmission(env);
    const admission = await preparing;
    return admission.admit(attemptId, visibilityDeadline);
  } };
}
