import { createDemoAccess } from "@/features/home/demo-handoff";
import { createDemoSuccessLinks } from "@/features/home/demo-links";

export function POST(request: Request) {
  if (
    request.headers.get("sec-fetch-site") === "cross-site" ||
    request.headers.get("x-pizzaos-demo") !== "open"
  )
    return new Response(null, { status: 403 });
  const links = createDemoSuccessLinks({
    clientHref: process.env.LINK_CLIENT,
    adminHref: process.env.LINK_ADMIN,
  });
  const access = createDemoAccess() ?? {
    client: { action: links[0].href },
    admin: { action: links[1].href },
  };
  return Response.json(access, { headers: { "Cache-Control": "no-store" } });
}
