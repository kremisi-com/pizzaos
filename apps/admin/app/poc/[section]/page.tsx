import { notFound } from "next/navigation";
import { getAdminTab } from "@/composition/admin-navigation";
import PocPage from "../page";

export default async function SectionPage({ params }: { params: Promise<{ section: string }> }) {
  const { section } = await params;
  const tab = getAdminTab(section);
  if (!tab || tab === "subscription" || tab === "agreements") notFound();
  return <PocPage />;
}
