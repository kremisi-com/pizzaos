import { proxyNetwork } from "@pizzaos/proxy-network";
import { siteCredential, siteService, serviceHeaders } from "@/features/showcase/server";

const reply = (status: number) =>
  Response.json({ ok: status === 200 }, { status, headers: { "Cache-Control": "no-store" } });
export async function POST(request: Request, { params }: { params: Promise<{ action: string }> }) {
  const { action } = await params;
  if (action !== "events" && action !== "leads") return reply(404);
  const base = siteService();
  if (!base) return reply(503);
  if (
    request.headers.get("content-type") !== "application/json" ||
    request.headers.get("sec-fetch-site") === "cross-site"
  )
    return reply(403);
  const limit = 16384;
  if (Number(request.headers.get("content-length")) > limit) return reply(413);
  const reader = request.body?.getReader();
  if (!reader) return reply(400);
  const bytes = new Uint8Array(limit);
  let length = 0;
  while (length <= limit) {
    const chunk = await reader.read();
    if (chunk.done) break;
    if (length + chunk.value.length > limit) {
      await reader.cancel();
      return reply(413);
    }
    bytes.set(chunk.value, length);
    length += chunk.value.length;
  }
  try {
    const response = await fetch(new URL("/v1/site/" + action, base), {
      method: "POST",
      headers: {
        ...serviceHeaders(),
        ...(await proxyNetwork(siteCredential(), request.headers)),
        "content-type": "application/json",
      },
      body: bytes.slice(0, length),
      signal: AbortSignal.timeout(6500),
      redirect: "error",
      cache: "no-store",
    });
    if (!response.ok) return reply([400, 409, 429].includes(response.status) ? response.status : 502);
    return reply((await response.json())?.ok === true ? 200 : 502);
  } catch {
    return reply(503);
  }
}
