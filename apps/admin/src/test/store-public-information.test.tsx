import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { IndividualStore } from "@pizzaos/domain";
import { StoreConfiguration } from "../features/individual-ordering/components/store-configuration";

afterEach(cleanup);
function setup() {
  const store: IndividualStore = { id: "roma", name: "Roma", latitude: 41.9, longitude: 12.5,
    acceptingOrders: true, ingredients: [], products: [], slots: [], deliveryBands: [], configurationRevision: "revision-original",
    publicInformation: { notice: "Avviso esistente", websiteUrl: "https://example.test" } };
  const onSave = vi.fn<(draft: IndividualStore, original: IndividualStore) => Promise<boolean | IndividualStore>>().mockResolvedValue(true);
  render(<StoreConfiguration store={store} isNew={false} section="profile" busy={false} onSave={onSave} onSearchAddress={async () => []} />);
  return { onSave, store };
}

describe("autosalvataggio informazioni pubbliche", () => {
  it("espone tutti i campi e salva il testo al blur conservando la revisione", async () => {
    const { onSave, store } = setup();
    expect(screen.getByText("Informazioni pubbliche")).toBeInTheDocument();
    for (const label of ["Sito web", "Facebook", "Instagram", "Informazioni sugli allergeni", "Servizi disponibili", "Metodi di pagamento"]) {
      expect(screen.getByLabelText(label)).toBeInTheDocument();
    }
    const notice = screen.getByLabelText("Avviso informativo");
    expect(notice).toHaveValue("Avviso esistente");
    fireEvent.change(notice, { target: { value: "<b>Avviso</b>" } });
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.blur(notice);
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0]).toEqual(expect.arrayContaining([
      expect.objectContaining({ configurationRevision: store.configurationRevision,
        publicInformation: { notice: "<b>Avviso</b>", websiteUrl: "https://example.test" } }), store,
    ]));
  });

  it("accoda i campi durante un salvataggio e usa il risultato confermato", async () => {
    const { onSave } = setup();
    let finish!: (saved: IndividualStore) => void;
    onSave.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const notice = screen.getByLabelText("Avviso informativo");
    fireEvent.change(notice, { target: { value: "Primo" } }); fireEvent.blur(notice);
    const services = screen.getByLabelText("Servizi disponibili");
    fireEvent.change(services, { target: { value: "Terrazza" } }); fireEvent.blur(services);
    expect(onSave).toHaveBeenCalledTimes(1);
    const saved = { ...onSave.mock.calls[0][0], configurationRevision: "revision-saved" };
    await act(async () => finish(saved));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(2));
    expect(onSave.mock.calls[1][0]).toMatchObject({ configurationRevision: "revision-saved", publicInformation: { notice: "Primo", services: "Terrazza" } });
    expect(onSave.mock.calls[1][1]).toEqual(saved);
  });

  it.each(["javascript:alert(1)", "https://", "https://user:pass@example.test"])("rifiuta %s e consente di svuotare un valore salvato", async value => {
    const { onSave } = setup();
    const website = screen.getByLabelText("Sito web");
    fireEvent.change(website, { target: { value } }); fireEvent.blur(website);
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.change(website, { target: { value: "" } }); fireEvent.blur(website);
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][0].publicInformation?.websiteUrl ?? "").toBe("");
    expect(screen.getByLabelText("Avviso informativo")).toHaveAttribute("maxlength", "2000");
    expect(website).toHaveAttribute("maxlength", "2048");
  });
});
