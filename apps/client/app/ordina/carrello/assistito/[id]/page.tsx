import { AssistedCartScreen } from "@/composition/assisted-cart-screen";
import { isStorefrontHost } from "@/composition/ordering-host";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import type { Metadata } from "next";

export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function AssistedCartPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)
    || !await isStorefrontHost((await headers()).get("host"))) notFound();
  return <AssistedCartScreen key={id} id={id} />;
}
