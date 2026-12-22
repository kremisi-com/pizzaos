import type { IndividualActor } from "@pizzaos/domain";
import { customerMcpScope } from "./contract";

export const customerScopes = [customerMcpScope, "pizzaos:orders:read", "pizzaos:orders:create",
  "pizzaos:orders:update", "pizzaos:orders:cancel"] as const;
export type CustomerScope = typeof customerScopes[number];
export type CustomerActor = IndividualActor & { museScopes?: readonly CustomerScope[] };

export interface MuseClient {
  clientId: string;
  redirectUri: string;
}

export function configuredMuseClient(env: NodeJS.ProcessEnv): MuseClient | undefined {
  const clientId = env.PIZZAOS_MUSE_CLIENT_ID;
  const redirectUri = env.PIZZAOS_MUSE_REDIRECT_URI;
  if (!clientId && !redirectUri) return;
  if (clientId && /^[a-zA-Z0-9._-]{1,128}$/.test(clientId) && redirectUri) {
    const url = new URL(redirectUri);
    if (url.protocol === "https:" && !url.username && !url.password && !url.hash && !url.port &&
        /^(?:[a-z0-9-]+\.)*muse\.ai$/.test(url.hostname) && url.href === redirectUri && !/[;'\s]/.test(redirectUri)) {
      return { clientId, redirectUri };
    }
  }
  throw new Error("Configurazione OAuth Muse non valida.");
}

export function parseMuseScopes(input: unknown): CustomerScope[] | undefined {
  if (typeof input !== "string" || !input) return;
  const values = input.split(" ");
  const scopes = customerScopes.filter(scope => values.includes(scope));
  return values.length === scopes.length ? scopes : undefined;
}

export function selectMuseScopes(requested: readonly CustomerScope[], selection: string[]) {
  const granted = parseMuseScopes(selection.join(" "));
  if (!granted || !granted.every(scope => requested.includes(scope))) return;
  return { granted, rejected: requested.filter(scope => !granted.includes(scope)) };
}
