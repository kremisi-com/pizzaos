import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { sandboxDemoOrigins } from "@pizzaos/domain";
import { sandboxMode } from "@/composition/operational-host";
import { AdminShell } from "@/composition/admin-shell";
import { getRequestOperationalHost } from "@/composition/operational-page";
import { getExperienceMode } from "@/composition/session-mode";
import { SignInScreen } from "@/features/identity/components/sign-in-screen";

export default async function PocPage() {
  const host = await getRequestOperationalHost();
  if (host?.surface !== "admin") notFound();
  const requestHeaders = await headers();
  const demo = await getExperienceMode(requestHeaders, (await cookies()).toString(), host.origin) === "demo";
  if (!demo && sandboxMode(requestHeaders) !== "off") redirect(sandboxDemoOrigins.landing);
  return demo ? <AdminShell /> : <SignInScreen returnTo="/operazioni" demoOnly />;
}
