import { cleanupDom, domFireEvent as fire, domScreen as screen, domWaitFor as waitFor, renderDom as render } from "@pizzaos/testing";
import { defaultSiteContent, topicIds, type SiteConsole, type TopicPage, type SiteLead } from "@pizzaos/domain";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SiteCmsScreen, type SiteApi } from "../features/site-cms";
import { interval } from "../features/site-cms/experiments";
import { leadsCsv } from "../features/site-cms/leads";
import { confirmed, same } from "../features/site-cms/session";

const pages: TopicPage[] = topicIds.map(id => ({
  id, visible: false, title: id, slug: id, seoTitle: id, description: id, intro: id,
  sections: ["Uno", "Due"].map(title => ({ title, text: id, image: "", alt: "" })),
  faq: [{ question: "Domanda", answer: "Risposta" }], related: []
}));
const content = { ...defaultSiteContent, pages, sections: defaultSiteContent.sections.slice(0, 2) };
const lead: SiteLead = {
  id: "one", requestId: "1", status: "new", notes: "", name: "Anna", contact: "a@example.org", message: "=1+2", kind: "demo",
  revision: 1, createdAt: "2026-01-01T10:00:00Z", attribution: { revision: 3, assignments: [{ experiment: "hero", variant: "D" }] }
};
const draft = { revision: 3, content };
const view: SiteConsole = { draft, published: draft, leads: [lead], metrics: [], history: [] };
const origin = "https://landing.example.org";
function apiFor(data = view) {
  return {
    read: vi.fn<SiteApi["read"]>().mockResolvedValue(data),
    write: vi.fn<SiteApi["write"]>(),
    version: vi.fn<SiteApi["version"]>(),
    upload: vi.fn<SiteApi["upload"]>()
  };
}
async function open(api: SiteApi) {
  render(<SiteCmsScreen api={api} origin={origin} />);
  await waitFor(() => expect(screen.getByText("Salva bozza")).toBeTruthy());
}
const click = (name: string) => fire.click(screen.getByText(name));
function editTitle() {
  const title = screen.getAllByLabelText("Titolo")[0] as HTMLInputElement;
  fire.change(title, { target: { value: "Nuovo titolo" } });
  return title;
}

afterEach(() => { cleanupDom(); vi.restoreAllMocks(); });
describe("Sito e marketing", () => {
  it("riconosce una risposta persa anche dopo modifiche indipendenti alla stessa pagina e ad altre", () => {
    const local = structuredClone(content);
    local.pages[0].visible = true;
    local.pages[0].sections[0].text = "Nuovo testo";
    const merged = structuredClone(local);
    merged.pages[1].intro = "Altro testo";
    merged.pages[0].title = "Altro titolo";
    const check = () => confirmed({ action: "save", expected: draft, content: local },
      { ...view, draft: { revision: 5, content: merged } });
    expect(check()).toBe(true);
    merged.pages[0].sections.reverse();
    expect(check()).toBe(false);
  });

  it("conserva il titolo della pagina dopo una risposta persa e una modifica incompatibile", async () => {
    const api = apiFor();
    await open(api);
    click("Pagine Tematiche");
    fire.click(screen.getByLabelText("Visibile"));
    fire.change(screen.getByLabelText("Titolo principale"), { target: { value: "Ritiro al banco" } });
    api.write.mockRejectedValueOnce(new TypeError("Connessione persa"));
    click("Salva bozza");
    await waitFor(() => expect(screen.getByText("Verifica esito")).toBeTruthy());
    const [change] = api.write.mock.calls[0];
    if (change.action !== "save") throw new Error("Operazione inattesa");
    expect(change.expected).toEqual(draft);
    expect(change.content.pages[0]).toMatchObject({ title: "Ritiro al banco", visible: true });
    const newer = structuredClone(change.content);
    newer.pages[0].title = "Conflitto";
    api.read.mockResolvedValue({ ...view, draft: { revision: 5, content: newer } });
    click("Verifica esito");
    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
    expect((screen.getByLabelText("Titolo principale") as HTMLInputElement).value).toBe("Ritiro al banco");
    expect(api.write).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Bozza salvata.")).toBeNull();
  });
  it("mantiene indipendenti le due spunte e verifica la risposta incerta", async () => {
    const full = { ...draft, content: defaultSiteContent };
    const api = apiFor({ ...view, draft: full, published: full });
    await open(api);
    const story = screen.getByLabelText("Più pizze, meno caos. Anche il sabato sera.");
    const platform = screen.getByLabelText("Tutto ciò che ti serve, in un’unica piattaforma.");
    fire.click(platform);
    expect(story.matches(":checked")).toBe(true);
    fire.click(story);
    fire.click(platform);
    expect(story.matches(":checked")).toBe(false);
    api.write.mockRejectedValueOnce(new TypeError("Connessione persa"));
    click("Salva bozza");
    await waitFor(() => expect(screen.getByText("Verifica esito")).toBeTruthy());
    const [change] = api.write.mock.calls[0];
    if (change.action !== "save") throw new Error("Operazione inattesa");
    expect(change.content).toEqual({ ...defaultSiteContent, capacityStoryVisible: false });
    expect(confirmed(change, { ...view, draft: { ...full, revision: 4 } })).toBe(false);
    expect(confirmed(change, { ...view, draft: { content: change.content, revision: 4 } })).toBe(true);
  });
  it("salva solo su richiesta, aggiorna il controllo A, riconcilia la risposta persa e pubblica con entrambe le revisioni", async () => {
    const api = apiFor();
    await open(api);
    editTitle();
    expect(api.write).not.toHaveBeenCalled();
    api.write.mockRejectedValueOnce(new TypeError("Connessione persa"));
    click("Salva bozza");
    await waitFor(() => expect(screen.getByText("Verifica esito")).toBeTruthy());
    const [change] = api.write.mock.calls[0];
    if (change.action !== "save") throw new Error("Operazione inattesa");
    expect(change.expected).toEqual(draft);
    expect(change.content.experiments[0].variants[0].title || change.content.sections[0].title).toBe("Nuovo titolo");
    expect(change.content.experiments[0].variants[1]).toEqual(content.experiments[0].variants[1]);
    const saved = { revision: 4, content: change.content };
    api.read.mockResolvedValue({ ...view, draft: saved });
    click("Verifica esito");
    await waitFor(() => expect(screen.getByText("Bozza salvata.")).toBeTruthy());
    expect(api.write).toHaveBeenCalledTimes(1);
    api.write.mockResolvedValue({ ...view, draft: saved, published: saved });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    click("Pubblica");
    await waitFor(() => expect(screen.getByText("Sito pubblicato.")).toBeTruthy());
    expect(api.write).toHaveBeenLastCalledWith({ action: "publish", draftRevision: 4, publishedRevision: 3 });
  });

  it("conserva il conflitto e non sostituisce la precondizione con una revisione concorrente", async () => {
    const api = apiFor();
    await open(api);
    const title = editTitle();
    api.write.mockRejectedValue(new Error("Connessione persa"));
    click("Salva bozza");
    await waitFor(() => expect(screen.getByText("Verifica esito")).toBeTruthy());
    api.read.mockResolvedValue({ ...view, draft: { revision: 4, content } });
    click("Verifica esito");
    await waitFor(() => expect(screen.getByText("Salva bozza")).toBeTruthy());
    expect(title.value).toBe("Nuovo titolo");
    click("Salva bozza");
    await waitFor(() => expect(api.write).toHaveBeenCalledTimes(2));
    expect(api.write.mock.calls[1][0]).toMatchObject({ expected: draft });
  });

  it("preserva la bozza editoriale durante il ricontatto, senza confondere le revisioni", async () => {
    const api = apiFor();
    await open(api);
    editTitle();
    click("Contatti commerciali");
    expect(screen.getByText(/hero · D/)).toBeTruthy();
    fire.change(screen.getByLabelText("Note e ricontatto"), { target: { value: "Domani" } });
    api.write.mockResolvedValue({ ...view, draft: { revision: 7, content }, leads: [{ ...lead, notes: "Domani", revision: 2 }] });
    click("Salva contatto");
    await waitFor(() => expect(screen.getByText("Contatto salvato.")).toBeTruthy());
    expect(api.write).toHaveBeenCalledWith({ action: "lead", id: "one", revision: 1, status: "new", notes: "Domani" });
    click("Sezioni");
    expect(screen.getByDisplayValue("Nuovo titolo")).toBeTruthy();
    click("Salva bozza");
    expect(api.write.mock.calls[1][0]).toMatchObject({ expected: draft });
    expect(leadsCsv([lead])).toContain('"' + "'=1+2" + '"');
  });

  it("confronta lo storico senza pubblicare e ripristina solo la bozza", async () => {
    const api = apiFor({ ...view, history: [{ revision: 2, author: "Editor", createdAt: lead.createdAt }] });
    api.version.mockResolvedValue({ revision: 2, content });
    await open(api);
    click("Storico");
    click("Vedi versione 2");
    await waitFor(() => expect(screen.getByText("Ripristina nella bozza")).toBeTruthy());
    expect(api.write).not.toHaveBeenCalled();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    api.write.mockResolvedValue(view);
    click("Ripristina nella bozza");
    await waitFor(() => expect(screen.getByText("Versione ripristinata nella bozza.")).toBeTruthy());
    expect(api.write).toHaveBeenCalledWith({ action: "restore", revision: 2, draftRevision: 3 });
  });

  it("segnala rapporti non interpretabili e intervalli descrittivi", () => {
    expect(interval({ views: 100, leads: 50 })).toMatch(/40,38.*59,62/);
    expect(interval({ views: 1, leads: 2 })).toBe("—");
    expect(interval({ views: 0, leads: 0 })).toBe("—");
  });

  it("non accoda pubblicazioni e ignora risposte tardive dopo lo smontaggio", async () => {
    const api = apiFor();
    await open(api);
    let resolve!: (data: SiteConsole) => void;
    const delayed = new Promise<SiteConsole>(finish => { resolve = finish; });
    api.write.mockReturnValue(delayed);
    editTitle();
    click("Salva bozza");
    click("Salva bozza");
    click("Pubblica");
    expect(api.write).toHaveBeenCalledTimes(1);
    cleanupDom();
    const next = apiFor({ ...view, draft: { revision: 42, content } });
    await open(next);
    resolve(view);
    await delayed;
    expect(screen.getByText("Bozza 42")).toBeTruthy();
    expect(next.write).not.toHaveBeenCalled();
  });

  it("ignora l’ordine delle proprietà ma rispetta quello delle sezioni e delle liste", () => {
    expect(same({ x: 1, y: 2 }, { y: 2, x: 1 })).toBe(true);
    expect(same(content.sections, [...content.sections].reverse())).toBe(false);
    expect(confirmed({ action: "lead", id: lead.id, revision: 1, status: "new", notes: "" }, view)).toBe(false);
  });
});
