import { SignInScreen } from "@/features/identity/components/sign-in-screen";
import { getRequestOperationalHost } from "@/composition/operational-page";
import { mcpInteractionId } from "@/composition/mcp-oauth-proxy";
import { registrationCallback, registrationParams } from "@/features/restaurant-onboarding/registration-query";
import { cookies } from "next/headers";

export default async function AccessPage({ searchParams }: { searchParams: Promise<{ area?: string; verifica?: string; error?: string; mcp?: string; plan?: string; site?: string }> }) {
  const query = await searchParams;
  const host = await getRequestOperationalHost();
  const area = host?.separateHosts ? host.surface : query.area === "rider" ? "rider" : "admin";
  let params = registrationParams(query);
  let registration = area === "admin" && query.area === "registrazione";
  if (area === "admin" && host && (query.verifica || query.error)) {
    const cookie = (await cookies()).get(host.origin.startsWith("https:") ? "__Secure-authjs.callback-url" : "authjs.callback-url");
    const callback = registrationCallback(host.origin, cookie?.value);
    if (callback !== undefined && !registration) { registration = true; params = callback; }
  }
  const mcp = area === "admin" && typeof query.mcp === "string" && mcpInteractionId.test(query.mcp)
    ? `/oauth/mcp/interaction/${query.mcp}` : undefined;

  return <SignInScreen area={area} registration={registration} returnTo={mcp ?? (area === "rider" ? "/rider" : registration ? "/registrazione" + (params ? "?" + params : "") : "/operazioni")} />;
}
