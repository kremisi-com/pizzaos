import { PlatformPage } from "@/composition/restaurant-onboarding-pages";

export default async function PlatformRestaurantsPage({ searchParams }: {
  searchParams: Promise<{ pizzeria?: string | string[] }>;
}) {
  const { pizzeria } = await searchParams;
  return <PlatformPage section="restaurants" selected={typeof pizzeria === "string" ? pizzeria : undefined} />;
}
