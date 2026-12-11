import { redirect } from "next/navigation";
import { OperationalPage } from "./operational-page";
import { OperationalBoardShell } from "./operational-board-shell";
import { adminHref } from "./admin-navigation";

export type OperationalBoardSearch = Promise<{ sede?: string | string[] }>;

export async function OperationalBoardPage({ searchParams, rules = false }: {
  searchParams: OperationalBoardSearch;
  rules?: boolean;
}) {
  const { sede } = await searchParams;
  if (typeof sede !== "string" || !sede) redirect(adminHref("orders"));
  return <OperationalPage surface="admin" section="operations" storeId={sede} requireStoreAccess>
    {identity => <OperationalBoardShell key={`${sede}:${rules}`} storeId={sede} superadmin={identity.superadmin} rules={rules} />}
  </OperationalPage>;
}
