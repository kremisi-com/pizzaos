import {
  createDemoRequestMessage,
  readDemoRequestFormData,
  validateDemoRequestData,
} from "@/features/home/demo-request-mail";
import { createDemoAccess, signDemoPasses } from "@/features/home/demo-handoff";
import { POLICY_CONSENT_MESSAGE } from "@/features/home/policy-links";
import { forwardSite, postSite } from "@/features/showcase/post-site";
import { deployedDestinations, publicLandingRequested } from "@/features/showcase/destinations";
import { isSandbox, sandbox, sandboxAuthority, sandboxCredentials } from "@/features/showcase/sandbox";

export async function POST(request: Request): Promise<Response> {
  const host = request.headers.get("host");
  const production = publicLandingRequested();
  if (production) {
    if (request.method !== "POST") return new Response(null, { status: 404 });
    try { deployedDestinations(host); } catch { return new Response(null, { status: 404 }); }
    if (request.headers.get("origin") !== "https://www.pizzaos.app") return new Response(null, { status: 403 });
  }
  const credentials = isSandbox() ? sandboxCredentials(host) : null;
  const reply = (status: number, demo = false) => {
    const demoAccess = demo && status === 200
      ? credentials ? signDemoPasses(credentials.handoff, sandbox) : createDemoAccess(host)
      : undefined;
    if (production && demo && status === 200 && !demoAccess) status = 503;
    return Response.json(
      {
        success: status === 200,
        ...(demoAccess ? { demoAccess } : {}),
        ...(status === 400 ? { error: "Controlla i dati inseriti." } : {}),
      },
      { status, headers: { "cache-control": "no-store" } },
    );
  };
  if (request.headers.get("sec-fetch-site") === "cross-site") return reply(403);
  if ((isSandbox() || sandboxAuthority(host) || request.headers.get("origin") === sandbox.origin) &&
      (!credentials || request.headers.get("origin") !== sandbox.origin)) return reply(403);
  if (Number(request.headers.get("content-length")) > 16384) return reply(413);
  const fields = await request.formData().catch(() => null);
  if (!fields) return reply(400);
  const data = readDemoRequestFormData(fields);
  if (production && (fields.getAll("requestType").length > 1 ||
    (fields.has("requestType") && !["contact", "demo"].includes(String(fields.get("requestType")))))) return reply(400);
  if (credentials && (fields.has("requestType") || fields.has("attribution") ||
    data.message !== createDemoRequestMessage("demo-access"))) return reply(400);
  if (validateDemoRequestData(data).length) return reply(400);
  const requestId = fields.get("requestId");
  if (typeof requestId !== "string" || !requestId) return reply(400);
  const raw = fields.get("attribution");
  let attribution: unknown;
  if (typeof raw === "string") {
    try {
      attribution = JSON.parse(raw);
    } catch {
      return reply(400);
    }
  }
  const input =
    data.requestType === "contact"
      ? {
          kind: "contact",
          contact: data.emailOrPhone,
          message: data.message,
        }
      : {
          kind: "demo",
          contact: data.email,
          store: data.pizzeriaName,
          message: [
            data.message,
            data.city && "Città " + data.city,
            POLICY_CONSENT_MESSAGE,
          ]
            .filter(Boolean)
            .join("\n"),
        };
  const bytes = new TextEncoder().encode(
    JSON.stringify({ ...input, requestId, attribution, name: data.name }),
  );
  if (bytes.length > 16384) return reply(413);
  const status = credentials
    ? await forwardSite(request, bytes, sandbox.api, "leads", {
        "x-pizzaos-origin": sandbox.admin,
        "x-pizzaos-proxy-secret": credentials.proxy,
      })
    : await postSite(request, "leads", bytes);
  return reply(status, input.kind === "demo");
}
