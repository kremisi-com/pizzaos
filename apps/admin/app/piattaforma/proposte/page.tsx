import { PrivateProposals } from "@/features/restaurant-onboarding/platform";

export default async function Proposals({ searchParams }: { searchParams: Promise<{ pizzeria?: string }> }) {
  const { pizzeria } = await searchParams;
  return (
    <main style={{ maxWidth: 1040, margin: "auto", padding: "clamp(10px,4vw,36px)" }}>
      <PrivateProposals selected={typeof pizzeria === "string" ? pizzeria : ""} />
    </main>
  );
}
