import type { SiteConsole, SiteSnapshot } from "@pizzaos/domain";
import type { SiteApi } from "../../features/site-cms";

async function request<T>(path = "", data?: unknown): Promise<T> {
  const response = await fetch("/api/pilot/v1/pilot/platform/site" + path, {
    method: data ? "POST" : "GET", credentials: "same-origin", cache: "no-store",
    headers: data ? { "Content-Type": "application/json" } : undefined,
    body: data ? JSON.stringify(data) : undefined
  });
  if (!response.ok) {
    const body: { message?: unknown } | null = await response.json().catch(() => null);
    throw Object.assign(new Error(response.status < 500 && typeof body?.message === "string"
      ? body.message : "Servizio temporaneamente non disponibile."), { status: response.status });
  }
  return response.json() as Promise<T>;
}

async function loadConsole(change?: Parameters<SiteApi["write"]>[0]): Promise<SiteConsole> {
  const { leadsCursor, historyCursor, ...view } = await request<SiteConsole>("", change);
  // A page failure after POST cannot be treated as rejection of the original mutation.
  try {
    let before = leadsCursor;
    const visited = new Set<string>();
    const ids = new Set(view.leads.map(item => item.id));
    while (before !== undefined) {
      if (typeof before !== "string" || !before.trim() || before !== view.leads.at(-1)?.id || visited.has(before)) throw new Error("Cursore contatti non valido.");
      visited.add(before);
      const page = await request<Pick<SiteConsole, "leads" | "leadsCursor">>("/leads?before=" + encodeURIComponent(before));
      if (!page.leads.length) throw new Error("Pagina contatti vuota.");
      for (const lead of page.leads) {
        if (!lead.id || ids.has(lead.id)) throw new Error("Contatto duplicato.");
        ids.add(lead.id);
        view.leads.push(lead);
      }
      before = page.leadsCursor;
    }
    let revision = historyCursor;
    while (revision !== undefined) {
      if (!Number.isSafeInteger(revision) || revision <= 0 || revision !== view.history.at(-1)?.revision) throw new Error("Cursore storico non valido.");
      const page = await request<Pick<SiteConsole, "history" | "historyCursor">>("/history?before=" + revision);
      if (!page.history.length) throw new Error("Pagina storico vuota.");
      let previous = revision;
      for (const item of page.history) {
        if (!Number.isSafeInteger(item.revision) || item.revision >= previous) throw new Error("Versione fuori ordine.");
        view.history.push(item);
        previous = item.revision;
      }
      revision = page.historyCursor;
    }
    return view;
  } catch (cause) {
    throw new Error("Caricamento incompleto di contatti o storico. Riprova.", { cause });
  }
}

export const siteApi: SiteApi = {
  read: () => loadConsole(),
  write: change => loadConsole(change),
  version: revision => request<SiteSnapshot>("/version?revision=" + revision),
  upload: dataUrl => request<{url: string}>("/image", { dataUrl })
};
