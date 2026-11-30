import { StoreInformationShell } from "@/composition/store-information-shell";

export default async function StoreInformationPage({ searchParams }: { searchParams: Promise<{ sede?: string }> }) {
  const { sede } = await searchParams;
  return <StoreInformationShell storeId={sede} />;
}
