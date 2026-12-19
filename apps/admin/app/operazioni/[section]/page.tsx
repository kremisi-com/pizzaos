import { notFound } from "next/navigation";
import { getAdminTab } from "@/composition/admin-navigation";
import IndividualOperationsPage, { type OperationsSearchParams } from "../operations";

export default async function SectionPage({ params, searchParams }: { params: Promise<{ section: string }>; searchParams: OperationsSearchParams }) {
  const { section } = await params;
  const tab = getAdminTab(section);
  if (!tab) notFound();
  return <IndividualOperationsPage searchParams={searchParams} tab={tab} />;
}
