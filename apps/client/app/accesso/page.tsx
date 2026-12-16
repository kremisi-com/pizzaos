import { SignInScreen } from "@/features/identity/components/sign-in-screen";
import { headers } from "next/headers";
import { getOrderingSiteIdentity, resolveClientHost } from "@/composition/ordering-host";

export default async function AccessPage({ searchParams }: { searchParams: Promise<{ ritorno?: string }> }) {
  const requested = (await searchParams).ritorno;
  const returnTo = typeof requested === "string" && /^\/ordina(?:[/?#]|$)/.test(requested) ? requested : "/ordina";
  const host = await resolveClientHost(await headers());
  const store = host?.storefront ? await getOrderingSiteIdentity(host.origin, await headers()) : undefined;
  return <SignInScreen returnTo={returnTo} store={store} />;
}
