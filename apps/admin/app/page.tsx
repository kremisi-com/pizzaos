import { AdminShell } from "@/composition/admin-shell";
import { IndividualOperationsShell } from "@/composition/individual-operations-shell";
import { RiderShell } from "@/composition/rider-shell";
import { OperationalPage, getRequestOperationalHost, riderHref } from "@/composition/operational-page";
import type { ReactElement } from "react";
import { cookies, headers } from "next/headers";
import { getExperienceMode } from "@/composition/session-mode";
import { redirect } from "next/navigation";
import { sandboxDemoOrigins } from "@pizzaos/domain";
import { sandboxMode } from "@/composition/operational-host";

export default async function AdminPage(): Promise<ReactElement>
{
  const host = await getRequestOperationalHost();
  const requestHeaders = await headers();
  if (host?.surface === "rider") return <OperationalPage surface="rider"><RiderShell /></OperationalPage>;
  if (host && await getExperienceMode(requestHeaders, (await cookies()).toString(), host.origin) === "demo") return <AdminShell />;
  if (["demo", "blocked"].includes(sandboxMode(requestHeaders))) redirect(sandboxDemoOrigins.landing);
  return <OperationalPage surface="admin" section="operations"><IndividualOperationsShell requireSuperadminStore riderHref={riderHref(host?.origin)}
    orderingDomain={process.env.PIZZAOS_ORDERING_DOMAIN?.trim().toLowerCase()} /></OperationalPage>;
}
