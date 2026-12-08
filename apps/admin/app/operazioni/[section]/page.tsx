import { notFound } from "next/navigation";
import { getAdminTab } from "@/composition/admin-navigation";
import IndividualOperationsPage, { type OperationsSearchParams } from "../page";

export default async function SectionPage({ params, searchParams }: { params: Promise<{ section: string }>; searchParams: OperationsSearchParams }) {
  const { section } = await params;
  if (!getAdminTab(section)) notFound();
  return <IndividualOperationsPage searchParams={searchParams} />;
}
