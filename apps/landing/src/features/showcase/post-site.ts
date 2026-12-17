import { proxyNetwork } from "@pizzaos/proxy-network";
import {
  siteCredential,
  siteService,
  serviceHeaders,
} from "@/features/showcase/server";

export async function postSite(
  request: Request,
  action: "leads" | "events",
  body: Uint8Array<ArrayBuffer>,
) {
  const base = siteService();
  if (!base) return 503;
  try {
    const response = await fetch(new URL("/v1/site/" + action, base), {
      method: "POST",
      headers: {
        ...serviceHeaders(),
        ...(await proxyNetwork(siteCredential(), request.headers)),
        "content-type": "application/json",
      },
      body,
      signal: AbortSignal.timeout(6500),
      redirect: "error",
      cache: "no-store",
    });
    if (!response.ok)
      return [400, 409, 429].includes(response.status) ? response.status : 502;
    return (await response.json())?.ok === true ? 200 : 502;
  } catch {
    return 503;
  }
}
