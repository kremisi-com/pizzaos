import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { sandboxDemoOrigins } from "@pizzaos/domain";
import { sandboxMode } from "@/composition/ordering-host";
import { ClientShell } from "@/composition/client-shell";
import { getExperienceMode } from "@/composition/session-mode";
import { SignInScreen } from "@/features/identity/components/sign-in-screen";

export default async function PocPage() {
  const requestHeaders = await headers();
  const demo = await getExperienceMode(requestHeaders, (await cookies()).toString()) === "demo";
  if (!demo && sandboxMode(requestHeaders) !== "off") redirect(sandboxDemoOrigins.landing);
  return demo ? <ClientShell /> : <SignInScreen returnTo="/ordina" demoOnly />;
}
