import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getOperationalIdentity } from "@/composition/operational-access";
import { getRequestOperationalHost } from "@/composition/operational-page";
import { OperationalServiceError } from "@/composition/operational-service-error";
import { RegistrationPage } from "@/composition/restaurant-onboarding-pages";

import { registrationParams, type RegistrationQuery } from "@/features/restaurant-onboarding/registration-query";

export default async function RestaurantRegistrationPage({ searchParams }: { searchParams: Promise<RegistrationQuery> }) {
  const host = await getRequestOperationalHost();
  if (!host) return <OperationalServiceError />;
  if (host.surface === "rider") redirect("/");
  const identity = await getOperationalIdentity("admin", (await cookies()).toString(), host.origin);
  if (identity.access === "anonymous") {
    const params = registrationParams(await searchParams);
    redirect("/accesso?area=registrazione" + (params ? "&" + params : ""));
  }
  if (identity.access === "unavailable") return <OperationalServiceError />;
  return <RegistrationPage />;
}
