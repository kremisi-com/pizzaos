import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useState } from "react";
import type { IndividualStore } from "@pizzaos/domain";
import { StoreConfiguration } from "../features/individual-ordering/components/store-configuration";
import { UnsavedChangesProvider, useConfirmNavigation, useUnsavedChanges } from "../features/unsaved-changes";

const store: IndividualStore = { id: "roma", name: "Roma", address: "Via Roma 1", latitude: 41.9, longitude: 12.5,
  acceptingOrders: true, ingredients: [], products: [], slots: [], deliveryBands: [] };
afterEach(() => { cleanup(); vi.restoreAllMocks(); history.replaceState(null, "", "/"); });

function Editor({ save }: { save: (draft: IndividualStore) => Promise<boolean> }) {
  const confirm = useConfirmNavigation();
  const [editing, setEditing] = useState(true);
  return <>{editing ? <StoreConfiguration store={store} isNew={false} section="profile" busy={false}
    onSearchAddress={async () => []} onSave={save} /> : <p>Altra schermata</p>}
    <button type="button" onClick={() => { if (confirm()) setEditing(false); }}>Cambia schermata</button></>;
}

it("protegge il testo prima del blur e conserva la coda quando si annulla l'uscita", async () => {
  let finish: ((saved: boolean) => void) | undefined;
  const save = vi.fn<(draft: IndividualStore) => Promise<boolean>>(() => new Promise(resolve => { finish = resolve; }));
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  render(<UnsavedChangesProvider><Editor save={save} /></UnsavedChangesProvider>);
  const input = screen.getByLabelText("Nome sede");
  fireEvent.change(input, { target: { value: "Roma centro" } });
  const unload = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(unload);
  expect(unload.defaultPrevented).toBe(true);
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Cambia schermata" }));
  expect(confirm).toHaveBeenCalledWith("Ci sono modifiche non ancora salvate. Vuoi uscire comunque?");
  expect(input).toHaveValue("Roma centro");
  fireEvent.blur(input);
  await waitFor(() => expect(save).toHaveBeenCalledOnce());
  fireEvent.click(screen.getByRole("button", { name: "Cambia schermata" }));
  expect(input).toHaveValue("Roma centro");
  await act(async () => finish?.(true));
  confirm.mockClear();
  fireEvent.click(screen.getByRole("button", { name: "Cambia schermata" }));
  expect(confirm).not.toHaveBeenCalled();
  expect(screen.getByText("Altra schermata")).toBeVisible();
});

it("avvisa dopo un salvataggio fallito e permette l'uscita solo alla conferma", async () => {
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  render(<UnsavedChangesProvider><Editor save={async () => false} /></UnsavedChangesProvider>);
  const input = screen.getByLabelText("Nome sede");
  fireEvent.change(input, { target: { value: "Roma centro" } }); fireEvent.blur(input);
  await screen.findByRole("button", { name: "Riprova salvataggio" });
  fireEvent.click(screen.getByRole("button", { name: "Cambia schermata" }));
  expect(input).toHaveValue("Roma centro");
  confirm.mockReturnValue(true);
  fireEvent.click(screen.getByRole("button", { name: "Cambia schermata" }));
  expect(screen.getByText("Altra schermata")).toBeVisible();
});

function HistoryEditor() {
  useUnsavedChanges(true);
  return <a href="/altra-pagina">Apri altra pagina</a>;
}

it("annullare un link o Indietro conserva il percorso corrente", async () => {
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  history.replaceState(null, "", "/operazioni/menu");
  render(<UnsavedChangesProvider><HistoryEditor /></UnsavedChangesProvider>);
  history.pushState(null, "", "/operazioni/profilo");
  const click = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 });
  screen.getByRole("link").dispatchEvent(click);
  expect(click.defaultPrevented).toBe(true);
  history.back();
  await waitFor(() => expect(confirm).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(location.pathname).toBe("/operazioni/profilo"));
});
