import { AdminShell } from "@/composition/admin-shell";
import { IndividualOperationsShell } from "@/composition/individual-operations-shell";
import { RiderShell } from "@/composition/rider-shell";
import { OperationalPage, getRequestOperationalHost } from "@/composition/operational-page";
import type { ReactElement } from "react";
import { cookies, headers } from "next/headers";
import { getExperienceMode } from "@/composition/session-mode";

export default async function AdminPage(): Promise<ReactElement>
{
  const host = await getRequestOperationalHost();
  if (host?.surface === "rider") return <OperationalPage surface="rider"><RiderShell /></OperationalPage>;
  if (host && await getExperienceMode(await headers(), (await cookies()).toString(), host.origin) === "demo") return <AdminShell />;
  return <OperationalPage surface="admin" section="operations"><IndividualOperationsShell requireSuperadminStore riderHref={process.env.PIZZAOS_RIDER_ORIGIN?.trim() || "/rider"}
    orderingDomain={process.env.PIZZAOS_ORDERING_DOMAIN?.trim().toLowerCase()} /></OperationalPage>;
}
