import { IndividualOperationsShell } from "@/composition/individual-operations-shell";
import { OperationalPage, getRequestOperationalHost, riderHref } from "@/composition/operational-page";
import { adminHref, type AdminTab } from "@/composition/admin-navigation";
import { redirect } from "next/navigation";

export type OperationsSearchParams = Promise<{ sede?: string | string[]; nuova?: string | string[] }>;

export default async function IndividualOperationsPage({ searchParams, tab }: { searchParams: OperationsSearchParams; tab?: AdminTab }) {
  const query = await searchParams;
  const storeId = typeof query.sede === "string" ? query.sede : undefined;
  const scoped = tab === "integrations" || tab === "agreements";
  if (scoped && query.sede !== undefined && !storeId) redirect(adminHref("orders"));
  const createStore = query.nuova === "1";
  const returnTo = scoped && storeId ? adminHref(tab, false, storeId) : undefined;
  return <OperationalPage surface="admin" section="operations" storeId={storeId} createStore={createStore}
    requireStoreAccess={Boolean(returnTo)} returnTo={returnTo}><IndividualOperationsShell
    requireSuperadminStore initialStoreId={storeId} riderHref={riderHref((await getRequestOperationalHost())?.origin)}
    orderingDomain={process.env.PIZZAOS_ORDERING_DOMAIN?.trim().toLowerCase()} /></OperationalPage>;
}
