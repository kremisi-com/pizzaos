import { notFound } from "next/navigation";
import { OperationalBoardPage, type OperationalBoardSearch } from "@/composition/operational-board-page";

export default async function Page({ params, searchParams }: {
  params: Promise<{ section: string }>;
  searchParams: OperationalBoardSearch;
}) {
  if ((await params).section !== "ordini") notFound();
  return <OperationalBoardPage searchParams={searchParams} rules />;
}
