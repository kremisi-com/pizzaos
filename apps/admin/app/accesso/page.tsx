import { SignInScreen } from "@/features/identity/components/sign-in-screen";
import { getRequestOperationalHost } from "@/composition/operational-page";
import { cookies } from "next/headers";

export default async function AccessPage({ searchParams }: { searchParams: Promise<{ area?: string; verifica?: string; error?: string }> }) {
  const query = await searchParams;
  const host = await getRequestOperationalHost();
  const area = host?.separateHosts ? host.surface : query.area === "rider" ? "rider" : "admin";
  let registration = area === "admin" && query.area === "registrazione";
  if (area === "admin" && host && (query.verifica || query.error)) {
    const cookie = (await cookies()).get(host.origin.startsWith("https:") ? "__Secure-authjs.callback-url" : "authjs.callback-url");
    registration ||= cookie?.value === `${host.origin}/registrazione`;
  }
  return <SignInScreen area={area} registration={registration} returnTo={area === "rider" ? "/rider" : registration ? "/registrazione" : "/operazioni"} />;
}
