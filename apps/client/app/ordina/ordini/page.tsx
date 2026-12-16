import { CustomerOrdersShell } from "@/composition/customer-orders-shell";
import { checkOrderingSite, resolveClientHost } from "@/composition/ordering-host";
import { headers } from "next/headers";

export default async function CustomerOrdersPage() {
  const host = await resolveClientHost(await headers());
  return <CustomerOrdersShell followOnly={host?.storefront && (host.site ?? await checkOrderingSite(host.origin, await headers())) === "hidden"} />;
}
