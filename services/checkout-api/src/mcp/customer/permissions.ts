import type { IndividualActor } from "@pizzaos/domain";
import { customerMcpScope } from "./contract";

export const customerScopes = [customerMcpScope, "pizzaos:orders:read", "pizzaos:orders:create",
  "pizzaos:orders:update", "pizzaos:orders:cancel"] as const;
export type CustomerScope = typeof customerScopes[number];
export type CustomerActor = IndividualActor & { museScopes?: readonly CustomerScope[] };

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
