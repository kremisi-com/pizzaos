import { IndividualOrderingShell } from "@/composition/individual-ordering-shell";
import { checkOrderingSite, resolveClientHost } from "@/composition/ordering-host";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

export default async function OrderingPage() {
  const host = await resolveClientHost((await headers()).get("host"));
  if (host?.storefront && (host.site ?? await checkOrderingSite(host.origin)) === "hidden") redirect("/ordina/ordini");
  return <IndividualOrderingShell view="checkout" storefront={host?.storefront ?? false} />;
}
