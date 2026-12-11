import { StorePromotionsShell } from "@/composition/store-promotions-shell";

export default async function PromotionPage({ params }: { params: Promise<{ id: string }> }) {
  return <StorePromotionsShell promotionId={(await params).id} orderingDomain={process.env.PIZZAOS_ORDERING_DOMAIN?.trim().toLowerCase()} />;
}
