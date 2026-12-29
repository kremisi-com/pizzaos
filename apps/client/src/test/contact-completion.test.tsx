import { createPhoneVerificationApi } from "../composition/api/phone-verification-api";
import { createCustomerContactApi } from "../composition/api/customer-contact-api";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanupDom, domFireEvent as fireEvent, domScreen as screen, domWaitFor as waitFor, renderDom } from "@pizzaos/testing";
import { ContactCompletionScreen } from "../features/identity/components/contact-completion-screen";
import { SignInScreen } from "../features/identity/components/sign-in-screen";
import { renderToStaticMarkup } from "react-dom/server";

afterEach(cleanupDom);
function fixture(phone = "") {
  const api = { session: vi.fn(async () => ({ actor: { id: "alice", name: "Alice", email: "alice@example.test" }, superadmin: false, storeIds: [] })) };
  const contactApi = { get: vi.fn(async () => ({ phone })), save: vi.fn(async (contact: { phone: string }) => contact) };
  const onContinue = vi.fn();
  renderDom(<ContactCompletionScreen api={api} contactApi={contactApi} returnTo="/ordina/checkout" onContinue={onContinue} />);
  return { api, contactApi, onContinue };
}

describe("telefono dopo l'accesso", () => {
  it("propone solo il salvataggio fino alla scadenza della prova e non reinvia SMS", async () => {
    const phone = "+393332222222";
    const api = { session: async () => ({ actor: { id: "alice", name: "Alice", email: "alice@example.test" }, superadmin: false, storeIds: [] }) };
    const contactApi = { get: async () => ({ phone: "", availableChannels: ["sms" as const] }), save: vi.fn() };
    const pending = { id: "sms", phone, expectedPhone: "", channel: "sms", status: "pending",
      expiresAt: new Date(Date.now() + 600_000).toISOString(), resendAt: new Date(Date.now() + 60_000).toISOString() } as const;
    const verificationApi = { start: vi.fn().mockResolvedValue(pending), get: vi.fn(), check: vi.fn().mockResolvedValue({ ...pending, status: "approved" }) };
    renderDom(<ContactCompletionScreen api={api} contactApi={contactApi} verificationApi={verificationApi} returnTo="/ordina/checkout" onContinue={vi.fn()} />);
    fireEvent.change(await screen.findByRole("textbox", { name: /Telefono/ }), { target: { value: phone } });
    fireEvent.click(screen.getByRole("button", { name: /Ricevi il codice via SMS/ }));
    fireEvent.change(await screen.findByLabelText(/Codice di verifica/), { target: { value: "123456" } });
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.useFakeTimers();
    try {
      await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Verifica codice" })); });
      const save = screen.getByRole<HTMLButtonElement>("button", { name: "Salva telefono" });
      expect(save.disabled).toBe(false);
      expect(screen.queryByRole("button", { name: "Verifica di nuovo" })).toBeNull();
      expect(screen.getByText(/Telefono verificato/)).toBeTruthy();
      await act(async () => { await vi.advanceTimersByTimeAsync(600_000); });
      expect(save.disabled).toBe(true);
      expect(screen.getByRole("button", { name: /Ricevi il codice via SMS/ })).toBeTruthy();
      expect(verificationApi.start).toHaveBeenCalledTimes(1);
      expect(contactApi.save).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); vi.unstubAllGlobals(); }
  });

  it("mantiene la sede tra lettura e invio, lasciando globale il profilo", async () => {
    const request = vi.fn<(url: string, options: RequestInit) => Promise<Response>>().mockImplementation(async () => Response.json({}));
    vi.stubGlobal("fetch", request);
    const input = { phone: "+393331234567", expectedPhone: "", channel: "sms" as const, requestId: "test" };
    try {
      await createCustomerContactApi("sede-a").get();
      expect(request.mock.calls[0][0]).toContain("customer-contact?storeId=sede-a");
      await createPhoneVerificationApi("sede-a").start(input);
      await createPhoneVerificationApi().start(input);
      await createPhoneVerificationApi().start({ ...input, storeId: "sede-b" });
      expect(request.mock.calls.slice(1).map(call => JSON.parse(String(call[1].body)))).toEqual([
        { ...input, storeId: "sede-a" }, input, { ...input, storeId: "sede-b" }
      ]);
      await expect(createPhoneVerificationApi("sede-a").start({ ...input, storeId: "sede-b" })).rejects.toThrow(/Sede/);
      expect(request).toHaveBeenCalledTimes(4);
    } finally { vi.unstubAllGlobals(); }
  });

  it.each(["/ordina/collegamento/abc", "/ordina/carrello/assistito/abc"])("completa la registrazione anche per %s senza acquisire il telefono", async returnTo => {
    const markup = renderToStaticMarkup(<SignInScreen returnTo={returnTo} />);
    const page = new DOMParser().parseFromString(markup, "text/html");
    for (const provider of ["google", "nodemailer"]) {
      expect(page.querySelector<HTMLInputElement>(`form[action="/api/pilot/auth/signin/${provider}"] input[name="callbackUrl"]`)?.value)
        .toBe("/accesso/telefono?ritorno=" + encodeURIComponent(returnTo));
    }
    const actor = { id: "alice", name: "Alice", email: "alice@example.test" };
    const documents = { termsVersion: "1", privacyVersion: "1", registration: true, termsAccepted: false, privacyRead: false };
    const done = { ...documents, termsAccepted: true, privacyRead: true, registration: false };
    const api = {
      session: vi.fn().mockResolvedValueOnce({ actor, documents }).mockResolvedValue({ actor, documents: done }),
      confirmDocuments: vi.fn().mockRejectedValueOnce(new Error("Risposta persa"))
    };
    const contactApi = { get: vi.fn(), save: vi.fn() };
    const onContinue = vi.fn();
    renderDom(<ContactCompletionScreen api={api} contactApi={contactApi} returnTo={returnTo} onContinue={onContinue} />);
    const confirm = await screen.findByRole<HTMLButtonElement>("button", { name: "Conferma documenti" });
    expect(screen.getAllByRole("checkbox")).toHaveLength(2);
    expect(screen.getByRole("link", { name: "termini PizzaOS" }).getAttribute("href")).toBe("/termini");
    expect(screen.getByRole("link", { name: "informativa privacy PizzaOS" }).getAttribute("href")).toBe("/privacy/pizzaos.pdf");
    expect(confirm.disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: /Accetto/ }));
    expect(confirm.disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: /Ho preso visione/ }));
    fireEvent.click(confirm);
    await screen.findByText("Risposta persa");
    expect(onContinue).not.toHaveBeenCalled();
    fireEvent.click(confirm);
    await waitFor(() => expect(onContinue).toHaveBeenCalledWith(returnTo));
    expect(api.confirmDocuments).toHaveBeenCalledExactlyOnceWith({ expectedCustomerId: actor.id,
      termsAccepted: true, privacyRead: true, termsVersion: "1", privacyVersion: "1" });
    expect(contactApi.get).not.toHaveBeenCalled();
  });

  it("Google e magic link tornano al completamento con il percorso del checkout", () => {
    const markup = renderToStaticMarkup(<SignInScreen returnTo="/ordina/checkout" />);
    const page = new DOMParser().parseFromString(markup, "text/html");
    for (const provider of ["google", "nodemailer"]) {
      expect(page.querySelector<HTMLInputElement>(`form[action="/api/pilot/auth/signin/${provider}"] input[name="callbackUrl"]`)?.value)
        .toBe("/accesso/telefono?ritorno=%2Fordina%2Fcheckout");
    }
  });

  it.each(["3331234567", "+393331234567"])("salva %s e riprende il checkout solo dopo la persistenza", async phone => {
    const f = fixture();
    let resolve!: (contact: { phone: string }) => void;
    f.contactApi.save.mockImplementation(() => new Promise(done => { resolve = done; }));
    fireEvent.change(await screen.findByRole("textbox", { name: /Telefono/ }), { target: { value: ` ${phone} ` } });
    fireEvent.click(screen.getByRole("button", { name: "Salva telefono" }));
    await waitFor(() => expect(f.contactApi.save).toHaveBeenCalledWith({ phone }, ""));
    expect(f.onContinue).not.toHaveBeenCalled();
    resolve({ phone });
    await waitFor(() => expect(f.onContinue).toHaveBeenCalledWith("/ordina/checkout"));
  });

  it("salta il form quando il numero è già disponibile", async () => {
    const f = fixture("3331234567");
    await waitFor(() => expect(f.onContinue).toHaveBeenCalledWith("/ordina/checkout"));
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(f.contactApi.save).not.toHaveBeenCalled();
  });

  it("conserva il numero dopo un errore e permette di ritentare", async () => {
    const f = fixture();
    f.contactApi.save.mockRejectedValueOnce(new Error("Offline"));
    const input = await screen.findByRole<HTMLInputElement>("textbox", { name: /Telefono/ });
    fireEvent.change(input, { target: { value: "3331234567" } });
    fireEvent.click(screen.getByRole("button", { name: "Salva telefono" }));
    await screen.findByRole("alert");
    expect(input.value).toBe("3331234567");
    expect(f.onContinue).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Salva telefono" }));
    await waitFor(() => expect(f.onContinue).toHaveBeenCalled());
  });

  it("riconosce una risposta persa dopo il salvataggio prima di ripetere la scrittura", async () => {
    const f = fixture();
    const input = await screen.findByRole<HTMLInputElement>("textbox", { name: /Telefono/ });
    f.contactApi.save.mockRejectedValueOnce(new Error("Risposta persa"));
    fireEvent.change(input, { target: { value: "3331234567" } }); fireEvent.click(screen.getByRole("button", { name: "Salva telefono" }));
    await screen.findByRole("alert");
    f.contactApi.get.mockResolvedValue({ phone: "3331234567" });
    fireEvent.click(screen.getByRole("button", { name: "Salva telefono" }));
    await waitFor(() => expect(f.onContinue).toHaveBeenCalledWith("/ordina/checkout"));
    expect(f.contactApi.save).toHaveBeenCalledTimes(1);
    expect(f.contactApi.get).toHaveBeenCalledTimes(2);
  });

  it("una modifica remota del telefono non viene sovrascritta durante il recupero", async () => {
    const f = fixture(); const input = await screen.findByRole<HTMLInputElement>("textbox", { name: /Telefono/ });
    f.contactApi.save.mockRejectedValueOnce(new Error("Risposta persa"));
    fireEvent.change(input, { target: { value: "3331234567" } }); fireEvent.click(screen.getByRole("button", { name: "Salva telefono" }));
    await screen.findByRole("alert"); f.contactApi.get.mockResolvedValue({ phone: "3339999999" });
    fireEvent.click(screen.getByRole("button", { name: "Salva telefono" }));
    await screen.findByText(/cambiato da un’altra sessione/);
    expect(f.contactApi.save).toHaveBeenCalledTimes(1); expect(f.onContinue).not.toHaveBeenCalled(); expect(input.value).toBe("3331234567");
    fireEvent.click(screen.getByRole("button", { name: "Ricarica telefono salvato" }));
    await waitFor(() => expect(f.onContinue).toHaveBeenCalledWith("/ordina/checkout"));
  });
});
