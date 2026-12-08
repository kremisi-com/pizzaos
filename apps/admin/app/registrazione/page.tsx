import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getOperationalIdentity } from "@/composition/operational-access";
import { getRequestOperationalHost } from "@/composition/operational-page";
import { OperationalServiceError } from "@/composition/operational-service-error";
import { RegistrationPage } from "@/composition/restaurant-onboarding-pages";

export default async function RestaurantRegistrationPage() {
  const host = await getRequestOperationalHost();
  if (!host) return <OperationalServiceError />;
  if (host.surface === "rider") redirect("/");
  const identity = await getOperationalIdentity("admin", (await cookies()).toString(), host.origin);
  if (identity.access === "anonymous") redirect("/accesso?area=registrazione");
  if (identity.access === "unavailable") return <OperationalServiceError />;
  return <RegistrationPage />;
}
