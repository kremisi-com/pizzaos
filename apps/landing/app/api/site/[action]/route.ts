import { postSite } from "@/features/showcase/post-site";
import { isSandbox, sandbox, sandboxAuthority } from "@/features/showcase/sandbox";
const reply = (status: number) =>
  Response.json({ ok: status === 200 }, { status, headers: { "Cache-Control": "no-store" } });
export async function POST(request: Request, { params }: { params: Promise<{ action: string }> }) {
  if (isSandbox() || sandboxAuthority(request.headers.get("host")) || request.headers.get("origin") === sandbox.origin) return reply(404);
  const { action } = await params;
  if (action !== "events" && action !== "leads") return reply(404);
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
  return reply(await postSite(request,action,bytes.slice(0,length)));
}
