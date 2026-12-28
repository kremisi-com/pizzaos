import { PlatformPage } from "@/composition/restaurant-onboarding-pages";

export default async function PlatformRestaurantsPage({ searchParams }: {
  searchParams: Promise<{ pizzeria?: string | string[]; demo?: string | string[] }>;
}) {
  const { pizzeria, demo } = await searchParams;
  return <PlatformPage section="restaurants" selected={typeof pizzeria === "string" ? pizzeria : undefined}
    demo={pizzeria === undefined && typeof demo === "string" ? demo : undefined} />;
}
