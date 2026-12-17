import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { materializePizzaMenu } from "@pizzaos/domain";
import type { IndividualIngredient, MenuDraft, PizzaEntry } from "@pizzaos/domain";
import { MenuDraftEditor } from "../features/catalog/components/menu-draft-editor";
import { PizzaTastePanel } from "../features/catalog/components/menu-pizza-panels";

afterEach(cleanup);
const entry: PizzaEntry = {
  id: "simple", name: "Simple", description: "Componi la tua pizza", available: true, priceCents: 600,
  doughIds: ["classico"], baseIds: ["rossa"], formatIds: ["standard"], toppingIds: ["olive"],
  standardDoughId: "classico", standardBaseId: "rossa", standardFormatId: "standard"
};
function initial(): MenuDraft {
  const component = (id: string, name: string) => ({ id, name, description: "", priceCents: 0, available: true, ingredients: {} });
  return materializePizzaMenu({ id: "menu", name: "Menu", products: [],
    sections: [{ id: "crea", name: "Crea la tua pizza", productIds: ["simple"] }], pizzaCatalog: {
      doughs: [component("classico", "Classico")], bases: [component("rossa", "Rossa")], formats: [component("standard", "Standard")],
      toppings: [{ ...component("olive", "Olive"), category: "Vegetali" }], tastes: [], formulas: [{ ...entry, offer: "Simple" }]
    } });
}
function Editor({ initialDraft, ingredients = [] }: { initialDraft?: MenuDraft; ingredients?: IndividualIngredient[] }) {
  const [draft, setDraft] = useState(initialDraft ?? initial);
  return <><MenuDraftEditor draft={draft} storeId="roma" ingredients={ingredients} onChange={setDraft} onUpload={() => undefined} />
    <output aria-label="Bozza corrente">{JSON.stringify(draft)}</output></>;
}
const current = () => JSON.parse(screen.getByLabelText("Bozza corrente").textContent ?? "{}") as MenuDraft;

describe("Catalogo pizza nel pannello", () => {
  it("applica l'anteprima anche alla combinazione custom conservandone dati e regole", async () => {
    const candidate = initial();
    const onChange = vi.fn();
    const completed = { id: "00000000-0000-4000-8000-000000000001", draftId: candidate.id, productId: "simple",
      status: "succeeded" as const, imageId: "generated-formula", createdAt: "2026-12-04T12:00:00Z" };
    render(<MenuDraftEditor draft={candidate} storeId="roma" ingredients={[]} onChange={onChange} onUpload={() => undefined}
      imageGeneration={{ start: vi.fn(), get: vi.fn(async () => completed), latest: vi.fn(async () => completed) }}
      uploadGenerationPhoto={async () => ({ id: "reference" })} />);
    fireEvent.click(screen.getByRole("button", { name: "Genera con AI" }));
    fireEvent.click(await screen.findByRole("button", { name: "Usa questa immagine" }));
    await waitFor(() => expect(onChange).toHaveBeenCalledOnce());
    const updated = onChange.mock.calls[0][0] as MenuDraft;
    expect(updated.pizzaCatalog?.formulas[0]).toMatchObject({ ...candidate.pizzaCatalog!.formulas[0], imageId: "generated-formula" });
    expect(updated.products.find(item => item.id === "simple")?.imageId).toBe("generated-formula");
    expect(updated.sections).toEqual(candidate.sections);
  });
  it("salva e rimuove il consiglio fra gli impasti del menu senza cambiare lo standard", () => {
    const candidate = initial();
    candidate.kitchenNotice = "Messaggio conservato";
    candidate.pizzaCatalog!.defaults = { doughId: "classico", baseId: "rossa", formatId: "standard" };
    candidate.pizzaCatalog!.doughs.push({ ...candidate.pizzaCatalog!.doughs[0], id: "integrale", name: "Integrale" });
    render(<Editor initialDraft={materializePizzaMenu(candidate)} />);
    expect(screen.queryByText("Avvertenze del menu")).toBeNull();
    expect(screen.queryByLabelText("Avvertenze dalla cucina")).toBeNull();
    fireEvent.change(screen.getByLabelText("Impasto consigliato"), { target: { value: "integrale" } });
    expect(current().pizzaCatalog!.formulas[0]).toMatchObject({ recommendedDoughId: "integrale", standardDoughId: "classico" });
    expect(current().kitchenNotice).toBe("Messaggio conservato");
    fireEvent.change(screen.getByLabelText("Impasto consigliato"), { target: { value: "" } });
    expect(current().pizzaCatalog!.formulas[0].recommendedDoughId).toBeUndefined();
  });

  it("mantiene operative le opzioni avanzate senza duplicare la scheda pizza o alterare le scelte salvate", () => {
    const candidate = initial();
    candidate.pizzaCatalog!.tastes = [{ ...entry, id: "margherita", name: "Margherita", imageId: "foto",
      includedToppingIds: ["olive"], previewImages: [{ doughId: "classico", baseId: "rossa", imagePath: "/pizza.png" }] }];
    candidate.pizzaCatalog!.toppings[0].ingredients = { olive: 1 };
    candidate.sections[0].productIds.push("margherita");
    const onUpload = vi.fn(), onRemove = vi.fn(), onClose = vi.fn();
    function Panel() {
      const [draft, setDraft] = useState(materializePizzaMenu(candidate));
      return <><PizzaTastePanel storeId="sede" draft={draft} taste={draft.pizzaCatalog!.tastes[0]}
        ingredients={[{ id: "olive", name: "Olive", stock: 30, unit: "kg" }]} onChange={setDraft}
        onUpload={onUpload} onRemove={onRemove} onClose={onClose} />
        <output aria-label="Bozza corrente">{JSON.stringify(draft)}</output></>;
    }
    render(<Panel />);
    fireEvent.click(screen.getByText("Foto e altre opzioni"));
    const editor = within(screen.getByRole("region", { name: "Modifica pizza" }));
    expect(editor.getAllByRole("heading", { name: "Margherita" })).toHaveLength(1);
    expect(editor.getAllByLabelText("Descrizione")).toHaveLength(1);
    expect(editor.queryByRole("region", { name: "Modifica gusto" })).toBeNull();
    for (const label of ["Nome gusto", "Prezzo completo in euro", "Sezione"]) expect(editor.queryByLabelText(label)).toBeNull();
    expect(editor.queryByText("Anteprima pizza come nel PoC")).toBeNull();
    for (const name of ["Impasti", "Basi", "Formati", "Topping consentiti e ingredienti inclusi"]) {
      expect(editor.queryByRole("group", { name })).toBeNull();
    }
    const dose = editor.getByLabelText("Unità di Olive");
    expect(dose).toHaveValue(1);
    fireEvent.change(editor.getByLabelText("Unità della dose · Unità di Olive"), { target: { value: "g" } });
    fireEvent.change(dose, { target: { value: "100" } });
    expect(editor.getByLabelText("Unità di Olive")).toBe(dose);
    expect(dose).toHaveValue(100);
    const changed = current().pizzaCatalog!;
    expect(changed.tastes[0].includedToppingIds).not.toContain("olive");
    expect(changed.toppings.find(item => item.id === changed.tastes[0].includedToppingIds[0])?.ingredients).toEqual({ olive: 0.1 });
    fireEvent.click(editor.getByLabelText("Disponibile per l’ordinazione"));
    fireEvent.click(editor.getByRole("button", { name: "Seleziona abbinamenti consigliati" }));
    fireEvent.click(within(editor.getByRole("group", { name: "Abbinamenti consigliati" })).getByLabelText("Simple"));
    const file = new File(["foto"], "pizza.png", { type: "image/png" });
    fireEvent.change(editor.getByLabelText("Carica foto del prodotto"), { target: { files: [file] } });
    expect(onUpload).toHaveBeenCalledWith(file);
    fireEvent.click(editor.getByRole("button", { name: "Rimuovi foto" }));
    expect(editor.queryByRole("button", { name: "Salva pizza" })).toBeNull();
    const taste = current().pizzaCatalog!.tastes[0];
    expect(taste).toMatchObject({ available: false, pairingProductIds: ["simple"],
      doughIds: entry.doughIds, baseIds: entry.baseIds, formatIds: entry.formatIds, toppingIds: entry.toppingIds,
      includedToppingIds: changed.tastes[0].includedToppingIds, previewImages: candidate.pizzaCatalog!.tastes[0].previewImages });
    fireEvent.change(editor.getByLabelText("Impasto consigliato"), { target: { value: "classico" } });
    expect(current().pizzaCatalog!.tastes[0].recommendedDoughId).toBe("classico");
    expect(taste.imageId).toBeUndefined();
    expect(current().pizzaCatalog!.toppings[0].ingredients).toEqual({ olive: 1 });
    expect(current().sections).toEqual(candidate.sections);
    fireEvent.click(editor.getByRole("button", { name: "Rimuovi gusto dalla bozza" }));
    expect(onRemove).toHaveBeenCalledOnce();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("disattiva e riattiva Pizza custom mantenendo combinazioni e riferimenti", () => {
    render(<Editor />);
    const before = structuredClone(current());
    fireEvent.click(screen.getByRole("switch", { name: "Pizza custom" }));
    expect(current().pizzaCatalog?.customEnabled).toBe(false);
    expect(current().pizzaCatalog?.formulas).toHaveLength(1);
    expect(current().pizzaCatalog?.formulas[0]).toMatchObject({ id: "simple", name: "Simple", priceCents: 600, toppingIds: [],
      standardDoughId: "classico", standardBaseId: "", standardFormatId: "standard" });
    expect(current().sections).toEqual(before.sections);
    expect(current().products.some(({ pizza }) => pizza?.kind === "formula")).toBe(false);
    fireEvent.click(screen.getByRole("switch", { name: "Pizza custom" }));
    expect(current().pizzaCatalog?.customEnabled).toBe(true);
    expect(current().products.find(({ id }) => id === "simple")?.pizza?.kind).toBe("formula");
    expect(current().products.find(({ id }) => id === "simple")?.extraOffer).toEqual(before.products[0].extraOffer);
  });

  it("cambia standard comuni conservando il prezzo commerciale della combinazione", () => {
    const candidate = initial();
    candidate.pizzaCatalog!.doughs.push({ id: "integrale", name: "Integrale", description: "", priceCents: 120, available: true, ingredients: {} });
    render(<Editor initialDraft={candidate} />);
    fireEvent.click(screen.getByRole("button", { name: /Impasti e formati/ }));
    fireEvent.click(screen.getByRole("radio", { name: "Integrale standard" }));
    expect(current().pizzaCatalog?.defaults?.doughId).toBe("integrale");
    expect(current().pizzaCatalog?.formulas[0]).toMatchObject({ priceCents: 600, standardDoughId: "integrale", doughIds: ["classico", "integrale"] });
    expect(current().products.find(({ id }) => id === "simple")).toMatchObject({ priceCents: 600 });
    expect(screen.queryByRole("button", { name: "Salva configurazione" })).toBeNull();
    fireEvent.click(screen.getAllByRole("button", { name: "Chiudi configurazione" })[0]);
    expect(current().pizzaCatalog?.defaults?.doughId).toBe("integrale");
    expect(screen.queryByRole("region", { name: "Impasti e formati" })).toBeNull();
  });

  it("modifica nome e regola libera senza scegliere preset né configurare ingredienti nella card", () => {
    render(<Editor />);
    fireEvent.change(screen.getByLabelText("Nome combinazione"), { target: { value: "La mia pizza" } });
    fireEvent.change(within(screen.getByRole("region", { name: "Pizza custom" })).getByLabelText("Descrizione"), { target: { value: "La combinazione della casa" } });
    fireEvent.change(screen.getByLabelText("Prezzo base in euro"), { target: { value: "9" } });
    fireEvent.change(screen.getByLabelText("Numero di extra scontati"), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText("Sconto sugli extra %"), { target: { value: "40" } });
    expect(current().pizzaCatalog?.formulas[0]).toMatchObject({ name: "La mia pizza", description: "La combinazione della casa", priceCents: 900, extraOffer: { quota: 2, percent: 40 } });
    expect(current().products[0]).toMatchObject({ name: "La mia pizza", description: "La combinazione della casa", priceCents: 900, extraOffer: { quota: 2, percent: 40 }, pizza: { kind: "formula" } });
    expect(screen.queryByLabelText("Formula sconto extra")).toBeNull();
  });

  it("trasferisce la base tra gli ingredienti ordinari modificabili senza duplicare la dose", () => {
    const candidate = initial();
    candidate.pizzaCatalog!.bases[0].ingredients = { farina: 2 };
    candidate.pizzaCatalog!.formulas = [];
    candidate.pizzaCatalog!.tastes = [{ ...entry, id: "margherita", name: "Margherita", includedToppingIds: [] }];
    candidate.sections[0].productIds = ["margherita"];
    const ingredients: IndividualIngredient[] = [{ id: "farina", name: "Farina", stock: 30 }, { id: "olive", name: "Olive", stock: 30 }];
    render(<Editor initialDraft={materializePizzaMenu(candidate)} ingredients={ingredients} />);
    fireEvent.click(screen.getByRole("button", { name: "Modifica Margherita" }));
    const editor = within(screen.getByRole("region", { name: "Modifica pizza" }));
    fireEvent.click(editor.getByRole("button", { name: "Seleziona ingredienti" }));
    const baseIngredient = editor.getByRole("checkbox", { name: "Farina" });
    expect(baseIngredient).toBeEnabled();
    expect(baseIngredient).toBeChecked();
    fireEvent.click(editor.getByRole("checkbox", { name: "Olive" }));
    expect(current().pizzaCatalog!.tastes[0].includedToppingIds).toHaveLength(2);
    expect(current().pizzaCatalog!.toppings.find(item => Object.hasOwn(item.ingredients, "olive"))?.ingredients).toEqual({ olive: 1 });
    expect(current().pizzaCatalog!.bases).toEqual([]);
    expect(current().pizzaCatalog!.toppings.find(item => Object.hasOwn(item.ingredients, "farina"))?.ingredients).toEqual({ farina: 2 });
    fireEvent.click(baseIngredient);
    expect(current().pizzaCatalog!.tastes[0].includedToppingIds).toHaveLength(1);
  });

  it("duplica e rimuove una formula senza trasformarla in un prodotto generico", () => {
    render(<Editor />);
    fireEvent.click(screen.getByRole("button", { name: "Duplica Simple" }));
    expect(current().pizzaCatalog?.formulas).toHaveLength(2);
    expect(current().products[1].pizza?.kind).toBe("formula");
    expect(current().sections[0].productIds).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Elimina combinazione" }));
    fireEvent.click(screen.getByRole("button", { name: "Conferma eliminazione prodotto" }));
    expect(current().pizzaCatalog?.formulas).toHaveLength(1);
    expect(current().products).toHaveLength(1);
    expect(current().sections[0].productIds).toEqual([current().pizzaCatalog!.formulas[0].id]);
    expect(current().products[0].pizza?.kind).toBe("formula");
  });
});
