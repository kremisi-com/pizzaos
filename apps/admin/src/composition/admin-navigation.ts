export const ADMIN_PATHS = {
  dashboard: "dashboard", orders: "ordini", catalog: "menu", inventory: "magazzino",
  customers: "clienti", marketing: "marketing", analytics: "analytics", delivery: "consegne",
  integrations: "integrazioni", subscription: "abbonamento", agreements: "accordi", profile: "profilo"
} as const;

export type AdminTab = keyof typeof ADMIN_PATHS;

export function getAdminTab(section: string): AdminTab | undefined {
  return (Object.keys(ADMIN_PATHS) as AdminTab[]).find(tab => ADMIN_PATHS[tab] === section);
}

export function adminHref(tab: AdminTab, demo = false, storeId?: string): string {
  const href = `${demo ? "/poc" : "/operazioni"}/${ADMIN_PATHS[tab]}`;
  return storeId && !demo ? `${href}?${new URLSearchParams({ sede: storeId })}` : href;
}

export function operationalBoardHref(storeId: string, rules = false): string {
  const search = new URLSearchParams({ sede: storeId });
  return `/operazioni/ordini/visualizzazione-operativa${rules ? "/regole" : ""}?${search}`;
}
