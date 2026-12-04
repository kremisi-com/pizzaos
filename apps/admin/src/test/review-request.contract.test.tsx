import { afterEach, describe, expect, it, vi } from "vitest";
import type { CustomerMarketingApi, CustomerReviewRequestConfiguration } from "@pizzaos/domain";
import { cleanupDom, domFireEvent as fireEvent, domScreen as screen, domWaitFor as waitFor, renderDom } from "@pizzaos/testing";
import { CustomerReviewRequestEditor } from "../features/customer-marketing";
import { UnsavedChangesProvider } from "../features/unsaved-changes";

const first = "https://g.page/r/first/review";
const second = "https://g.page/r/second/review";
const third = "https://g.page/r/third/review";
const initial: CustomerReviewRequestConfiguration = { enabled: false, googleReviewUrl: first };
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(yes => { resolve = yes; }); return { promise, resolve }; }
function fixture(value = initial) {
  let saved = { ...value };
  const api = {
    reviewRequest: vi.fn<CustomerMarketingApi["reviewRequest"]>(async () => ({ ...saved })),
    saveReviewRequest: vi.fn<CustomerMarketingApi["saveReviewRequest"]>(async (_store, input) => {
      saved = { enabled: input.enabled?.value ?? saved.enabled, googleReviewUrl: input.googleReviewUrl ? input.googleReviewUrl.value : saved.googleReviewUrl };
      return { ...saved };
    })
  };
  return { api, onSaved: vi.fn(), setSaved: (value: CustomerReviewRequestConfiguration) => { saved = value; } };
}
const link = () => screen.getByLabelText<HTMLInputElement>("Link Google per la recensione");
const toggle = () => screen.getByLabelText<HTMLInputElement>("Richiesta recensione attiva");
function edit(url: string) { fireEvent.change(link(), { target: { value: url } }); fireEvent.blur(link()); }
afterEach(() => { cleanupDom(); vi.restoreAllMocks(); });

describe("richiesta recensione: contratto editor", () => {
  it("mostra il testo approvato, salva il link al blur e attiva solo con HTTPS senza credenziali", async () => {
    const f = fixture({ enabled: false, googleReviewUrl: null });
    renderDom(<CustomerReviewRequestEditor api={f.api} storeId="store-a" initial={{ enabled: false, googleReviewUrl: null }} onSaved={f.onSaved} />);
    expect(toggle().disabled).toBe(true);
    fireEvent.change(link(), { target: { value: "https://user:secret@example.test" } }); fireEvent.blur(link());
    expect(toggle().disabled).toBe(true); expect(f.api.saveReviewRequest).not.toHaveBeenCalled();
    fireEvent.change(link(), { target: { value: first } });
    expect(f.api.saveReviewRequest).not.toHaveBeenCalled(); fireEvent.blur(link());
    await waitFor(() => expect(f.api.saveReviewRequest).toHaveBeenCalledWith("store-a", { googleReviewUrl: { expected: null, value: first } }));
    await waitFor(() => expect(screen.getByText("Nessuna modifica da salvare.")).toBeTruthy());
    fireEvent.click(toggle());
    await waitFor(() => expect(f.api.saveReviewRequest).toHaveBeenLastCalledWith("store-a", { enabled: { expected: false, value: true } }));
    expect(screen.getByText(/Com’è stata la tua esperienza con/)).toBeTruthy();
    expect(screen.getByText(/Le richieste già programmate mantengono/)).toBeTruthy();
  });

  it("una risposta con un campo remoto indipendente non lo riscrive", async () => {
    const f = fixture();
    f.api.saveReviewRequest.mockResolvedValueOnce({ enabled: true, googleReviewUrl: second });
    renderDom(<CustomerReviewRequestEditor api={f.api} storeId="store-a" initial={initial} onSaved={f.onSaved} />);
    edit(second);
    await waitFor(() => expect(toggle().checked).toBe(true));
    expect(f.api.saveReviewRequest).toHaveBeenCalledWith("store-a", { googleReviewUrl: { expected: first, value: second } });
    expect(f.api.saveReviewRequest).toHaveBeenCalledTimes(1);
  });

  it("elimina il link soltanto insieme alla disattivazione e manda null esplicito", async () => {
    const f = fixture({ enabled: true, googleReviewUrl: first });
    renderDom(<CustomerReviewRequestEditor api={f.api} storeId="store-a" initial={{ enabled: true, googleReviewUrl: first }} onSaved={f.onSaved} />);
    edit(""); expect(f.api.saveReviewRequest).not.toHaveBeenCalled();
    fireEvent.click(toggle());
    await waitFor(() => expect(f.api.saveReviewRequest).toHaveBeenCalledWith("store-a", {
      enabled: { expected: true, value: false }, googleReviewUrl: { expected: first, value: null }
    }));
  });

  it("adotta una configurazione remota quando l’editor è pulito senza inviare scritture", () => {
    const f = fixture();
    const view = renderDom(<CustomerReviewRequestEditor api={f.api} storeId="store-a" initial={initial} onSaved={f.onSaved} />);
    view.rerender(<CustomerReviewRequestEditor api={f.api} storeId="store-a" initial={{ enabled: true, googleReviewUrl: second }} onSaved={f.onSaved} />);
    expect(link().value).toBe(second); expect(toggle().checked).toBe(true);
    expect(f.api.saveReviewRequest).not.toHaveBeenCalled();
  });

  it("preserva l’ultima modifica accodata e usa la conferma precedente per lo stesso campo", async () => {
    const f = fixture(); const gate = deferred<CustomerReviewRequestConfiguration>();
    f.api.saveReviewRequest.mockImplementationOnce(async () => gate.promise);
    renderDom(<CustomerReviewRequestEditor api={f.api} storeId="store-a" initial={initial} onSaved={f.onSaved} />);
    edit(second); await waitFor(() => expect(f.api.saveReviewRequest).toHaveBeenCalledTimes(1));
    edit(third); gate.resolve({ ...initial, googleReviewUrl: second });
    await waitFor(() => expect(f.api.saveReviewRequest).toHaveBeenCalledTimes(2));
    expect(f.api.saveReviewRequest.mock.calls[1]).toEqual(["store-a", { googleReviewUrl: { expected: second, value: third } }]);
    expect(link().value).toBe(third);
  });

  it("conserva la bozza e ferma la coda quando il campo accodato cambia anche sul server", async () => {
    const f = fixture(); const gate = deferred<CustomerReviewRequestConfiguration>();
    f.api.saveReviewRequest.mockImplementationOnce(async () => gate.promise);
    renderDom(<CustomerReviewRequestEditor api={f.api} storeId="store-a" initial={initial} onSaved={f.onSaved} />);
    edit(second); await waitFor(() => expect(f.api.saveReviewRequest).toHaveBeenCalledTimes(1));
    edit(third); gate.resolve({ ...initial, googleReviewUrl: "https://g.page/r/remote/review" });
    await screen.findByRole("alert"); expect(link().value).toBe(third);
    expect(f.api.saveReviewRequest).toHaveBeenCalledTimes(1);
  });

  it("rilegge dopo risposta persa e non ripete un commit già confermato", async () => {
    const f = fixture();
    f.api.saveReviewRequest.mockImplementationOnce(async () => { f.setSaved({ enabled: true, googleReviewUrl: second }); throw new TypeError("Lost response"); });
    renderDom(<CustomerReviewRequestEditor api={f.api} storeId="store-a" initial={initial} onSaved={f.onSaved} />);
    edit(second); fireEvent.click(await screen.findByRole("button", { name: "Riprova salvataggio" }));
    await waitFor(() => expect(f.api.reviewRequest).toHaveBeenCalledWith("store-a"));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(f.api.saveReviewRequest).toHaveBeenCalledTimes(1); expect(toggle().checked).toBe(true);
  });

  it("rifiuta il retry se la riconciliazione trova lo stesso campo modificato altrove", async () => {
    const f = fixture();
    f.api.saveReviewRequest.mockRejectedValueOnce(new TypeError("Lost response"));
    f.api.reviewRequest.mockResolvedValue({ ...initial, googleReviewUrl: third });
    renderDom(<CustomerReviewRequestEditor api={f.api} storeId="store-a" initial={initial} onSaved={f.onSaved} />);
    edit(second); fireEvent.click(await screen.findByRole("button", { name: "Riprova salvataggio" }));
    await screen.findByText(/Il campo è cambiato altrove/);
    expect(f.api.saveReviewRequest).toHaveBeenCalledTimes(1); expect(link().value).toBe(second);
  });

  it("ignora letture tardive durante l’editing e non prosegue la coda dopo cambio sede", async () => {
    const f = fixture(); const gate = deferred<CustomerReviewRequestConfiguration>();
    f.api.saveReviewRequest.mockImplementationOnce(async () => gate.promise);
    const view = renderDom(<CustomerReviewRequestEditor key="store-a" api={f.api} storeId="store-a" initial={initial} onSaved={f.onSaved} />);
    edit(second); await waitFor(() => expect(f.api.saveReviewRequest).toHaveBeenCalledTimes(1));
    edit(third);
    view.rerender(<CustomerReviewRequestEditor key="store-a" api={f.api} storeId="store-a" initial={{ ...initial, googleReviewUrl: "https://g.page/r/remote/review" }} onSaved={f.onSaved} />);
    expect(link().value).toBe(third);
    view.rerender(<CustomerReviewRequestEditor key="store-b" api={f.api} storeId="store-b" initial={initial} onSaved={f.onSaved} />);
    await Promise.resolve(); gate.resolve({ ...initial, googleReviewUrl: second });
    await Promise.resolve(); await Promise.resolve();
    expect(link().value).toBe(first); expect(f.api.saveReviewRequest).toHaveBeenCalledTimes(1); expect(f.onSaved).not.toHaveBeenCalled();
  });

  it("impedisce l’uscita senza conferma con un link incompleto", () => {
    const f = fixture();
    renderDom(<UnsavedChangesProvider><CustomerReviewRequestEditor api={f.api} storeId="store-a" initial={initial} onSaved={f.onSaved} /></UnsavedChangesProvider>);
    fireEvent.change(link(), { target: { value: "https://" } });
    const event = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(f.api.saveReviewRequest).not.toHaveBeenCalled();
  });
});
