import { ClientShell } from "@/composition/client-shell";
import { IndividualOrderingShell } from "@/composition/individual-ordering-shell";
import type { ReactElement } from "react";
import { cookies, headers } from "next/headers";
import { getExperienceMode } from "@/composition/session-mode";
import { resolveClientHost, sandboxMode } from "@/composition/ordering-host";
import { redirect } from "next/navigation";
import { sandboxDemoOrigins } from "@pizzaos/domain";

export default async function ClientPage(): Promise<ReactElement>
{
  const requestHeaders = await headers();
  const host = await resolveClientHost(requestHeaders);
  if (host?.storefront || await getExperienceMode(requestHeaders, (await cookies()).toString()) !== "demo") {
    if (["demo", "blocked"].includes(sandboxMode(requestHeaders))) redirect(sandboxDemoOrigins.landing);
    return <IndividualOrderingShell storefront={host?.storefront} />;
  }
  return <ClientShell />;
}
