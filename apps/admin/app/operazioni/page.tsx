import { IndividualOperationsShell } from "@/composition/individual-operations-shell";
import { OperationalPage } from "@/composition/operational-page";

export type OperationsSearchParams = Promise<{ sede?: string | string[]; nuova?: string | string[] }>;

export default async function IndividualOperationsPage({ searchParams }: { searchParams: OperationsSearchParams }) {
  const query = await searchParams;
  const storeId = typeof query.sede === "string" ? query.sede : undefined;
  const createStore = query.nuova === "1";
  return <OperationalPage surface="admin" section="operations" storeId={storeId} createStore={createStore}><IndividualOperationsShell
    requireSuperadminStore initialStoreId={storeId} riderHref={process.env.PIZZAOS_RIDER_ORIGIN?.trim() || "/rider"}
    orderingDomain={process.env.PIZZAOS_ORDERING_DOMAIN?.trim().toLowerCase()} /></OperationalPage>;
}
