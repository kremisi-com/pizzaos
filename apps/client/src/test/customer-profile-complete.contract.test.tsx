// Independent acceptance tests: approved requirements/public contracts only.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CustomerAccountProfile, CustomerCommunicationPreferences, CustomerOfMonthOffer, PhoneVerification, PhoneVerificationStart } from "@pizzaos/domain";
import { cleanupDom, domFireEvent as fireEvent, domScreen as screen, domWaitFor as waitFor, renderDom } from "@pizzaos/testing";
import { FoodProfileShell } from "../composition/food-profile-shell";

vi.mock("../features/menu", () => ({ useMenuPreferences: () => ({}), FoodPreferenceEditor: () => <div>Preferenze alimentari esistenti</div> }));
const base = "/api/pilot/v1/pilot";
const program = { enabled: true, pointsPerEuro: 1, rewardPoints: 100, rewardCents: 500, revision: 1 };
function reply(value: unknown, status = 200) { return new Response(JSON.stringify(value), { status }); }
function deferred() { let release: () => void = () => undefined; const promise = new Promise<void>(resolve => { release = resolve; }); return { promise, release }; }
function fixture(verificationEnabled = false) {
  const state: {
    profile: CustomerAccountProfile; preferences: Record<string, CustomerCommunicationPreferences>; guest: boolean;
    patchGate: Promise<void> | null; readGate: Promise<void> | null; lostResponse: boolean; forceConflict: boolean; profileReads: number;
  } = { profile: { name: "Alice", email: "alice@example.test", phone: "3331111111", birthDate: null, birthdayStores: [], birthdayForPizzaOS: false, billing: null }, preferences: {}, guest: false, patchGate: null, readGate: null, lostResponse: false, forceConflict: false, profileReads: 0 };
  if (verificationEnabled) {
    state.profile.phoneVerificationChannels = ["sms", "whatsapp"];
    state.profile.phoneVerificationStatus = "legacy";
  }
  const writes: unknown[] = [];
  const awards: Record<string, CustomerOfMonthOffer[]> = {};
  const verificationRequests: PhoneVerificationStart[] = [];
  let challenge: PhoneVerification | null = null;
  const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input); const method = init?.method ?? "GET";
    if (url === `${base}/session`) return reply({ actor: state.guest ? null : { id: "alice", name: state.profile.name, email: state.profile.email }, superadmin: false, storeIds: [] });
    if (url === `${base}/stores`) return reply([{ id: "store-a", name: "Sede A" }, { id: "store-b", name: "Sede B" }]);
    if (url === `${base}/phone-verifications` && method === "POST") {
      const request = JSON.parse(String(init?.body)) as PhoneVerificationStart;
      verificationRequests.push(request);
      challenge = { id: "profile-phone-proof", phone: request.phone, expectedPhone: request.expectedPhone, channel: request.channel, status: "pending", expiresAt: new Date(Date.now() + 600_000).toISOString(), resendAt: new Date(Date.now() + 60_000).toISOString() };
      return reply(challenge);
    }
    if (url === `${base}/phone-verifications/profile-phone-proof/check` && method === "POST") {
      if (!challenge) throw new Error("Nessuna verifica richiesta");
      challenge = { ...challenge, status: "approved" };
      return reply(challenge);
    }
    if (url === `${base}/phone-verifications/profile-phone-proof` && method === "GET") return reply(challenge);
    if (url === `${base}/customer-profile`) {
      if (method === "GET") { state.profileReads++; const value = structuredClone(state.profile); const gate = state.readGate; state.readGate = null; if (gate) await gate; return reply(value); }
      if (method !== "PATCH") throw new Error(`Unexpected method ${method}`);
      const body: unknown = JSON.parse(String(init?.body)); writes.push(body);
      const gate = state.patchGate; state.patchGate = null; if (gate) await gate;
      if (state.forceConflict) { state.profile.name = "Nome remoto"; return reply({ code: "revision_conflict", message: "Il profilo è stato modificato altrove." }, 409); }
      if (!body || typeof body !== "object") throw new Error("Invalid mutation");
      const changes = body as Record<string, unknown>;
      for (const key of ["name", "phone", "birthDate", "birthdayForPizzaOS", "birthdayStores", "billing"] as const) {
        const change = changes[key]; if (change === undefined) continue;
        if (!change || typeof change !== "object" || !("expected" in change) || !("value" in change)) throw new Error("Expected/value required");
        if (JSON.stringify(state.profile[key]) !== JSON.stringify(change.expected) && JSON.stringify(state.profile[key]) !== JSON.stringify(change.value)) return reply({ code: "revision_conflict", message: "Dato modificato altrove." }, 409);
      }
      for (const key of ["name", "phone", "birthDate", "birthdayForPizzaOS", "birthdayStores", "billing"] as const) {
        const change = changes[key]; if (change && typeof change === "object" && "value" in change) Object.assign(state.profile, { [key]: change.value });
      }
      if (state.lostResponse) { state.lostResponse = false; throw new TypeError("Network response lost after commit"); }
      return reply(structuredClone(state.profile));
    }
    if (url === `${base}/customer-contact`) return reply({ phone: state.profile.phone });
    const storeId = url.includes("store-b") ? "store-b" : "store-a";
    if (url.endsWith("/loyalty")) return reply({ storeId, program, balancePoints: 170, heldPoints: 20, availablePoints: 150, movements: [] });
    if (url.endsWith("/customer-coupons")) return reply([{ id: "coupon-a", code: "PERSONALE", kind: "percent", value: 1000, startsAt: null, endsAt: "2027-01-01T00:00:00Z", minimumCents: 0, productIds: [], personal: true, available: true }]);
    if (url.endsWith("/offers/awards")) return reply(awards[storeId] ?? []);
    if (url.endsWith("/customer-communications")) {
      const current = state.preferences[storeId] ??= { email: false, push: false };
      if (method === "PATCH") {
        const mutation: unknown = JSON.parse(String(init?.body));
        if (!mutation || typeof mutation !== "object") throw new Error("Invalid preferences");
        for (const channel of ["email", "push"] as const) {
          const change = (mutation as Record<string, unknown>)[channel];
          if (change && typeof change === "object" && "expected" in change && "value" in change && typeof change.value === "boolean") {
            if (current[channel] !== change.expected && current[channel] !== change.value) return reply({ code: "revision_conflict", message: "Preferenza modificata altrove." }, 409);
            current[channel] = change.value;
          }
        }
      }
      return reply({ ...current });
    }
    if (url.endsWith("/customer-plans")) return reply([]);
    if (url.endsWith("/customer-membership")) return reply(null);
    if (url.includes("/push?")) return reply({ enabled: false, publicKey: null, subscribed: false });
    throw new Error(`Unexpected request: ${method} ${url}`);
  });
  vi.stubGlobal("fetch", fetcher);
  return { state, writes, awards, fetcher, verificationRequests };
}
function openSection(text: string) {
  const summary = [...document.querySelectorAll("summary")].find(element => element.textContent?.includes(text));
  if (summary && !summary.parentElement?.hasAttribute("open")) fireEvent.click(summary);
}
async function ready() {
  await waitFor(() => expect([...document.querySelectorAll("summary")].some(element => element.textContent?.includes("Dati personali"))).toBe(true));
  openSection("Dati personali");
  await waitFor(() => expect(screen.getByRole<HTMLInputElement>("textbox", { name: /^Nome$/i }).value).toBe("Alice"));
}
afterEach(() => { cleanupDom(); vi.unstubAllGlobals(); window.localStorage.clear(); window.history.replaceState(null, "", "/"); });

describe("profilo mobile completo: contratto indipendente", () => {
  it("mostra l’offerta assegnata in Fedeltà e vantaggi preservando la sede al passaggio al dettaglio", async () => {
    const f = fixture();
    f.awards["store-a"] = [{ id: "award-a", title: "Menu del mese", endsAt: "2030-01-15T09:00:00Z", available: true, activationId: null }];
    renderDom(<FoodProfileShell />);
    await ready();
    openSection("Fedeltà e vantaggi");
    const link = await screen.findByRole("link", { name: "Apri promozione" });
    expect(link.getAttribute("href")).toBe("/ordina/promozioni/award-a?sede=store-a");
    fireEvent.change(screen.getByLabelText("Sede"), { target: { value: "store-b" } });
    await waitFor(() => expect(f.fetcher).toHaveBeenCalledWith(`${base}/stores/store-b/offers/awards`, expect.objectContaining({ method: "GET" })));
    expect(screen.queryByText("Menu del mese")).toBeNull();
  });

  it("verifica il candidato senza salvare prima della conferma unica dei dati personali", async () => {
    const f = fixture(true); renderDom(<FoodProfileShell />); await ready();
    const name = screen.getByRole<HTMLInputElement>("textbox", { name: /^Nome$/i });
    const phone = screen.getByRole<HTMLInputElement>("textbox", { name: /Telefono/i });
    fireEvent.change(name, { target: { value: "Alice aggiornata" } });
    fireEvent.change(phone, { target: { value: "+393332222222" } });
    fireEvent.click(screen.getByRole("button", { name: "Conferma nuovi dati" }));
    expect(f.writes).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Ricevi il codice su WhatsApp" }));
    const code = await screen.findByLabelText<HTMLInputElement>(/Codice di verifica/i);
    expect(f.verificationRequests).toEqual([expect.objectContaining({ phone: "+393332222222", expectedPhone: "3331111111", channel: "whatsapp" })]);
    fireEvent.change(code, { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: /^Verifica codice$/i }));
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Verifica codice$/i })).toBeNull());
    expect(screen.getByText(/Telefono verificato/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Verifica di nuovo" })).toBeNull();
    expect(f.state.profile).toMatchObject({ name: "Alice", phone: "3331111111" });
    expect(f.writes).toHaveLength(0);
    expect(name.value).toBe("Alice aggiornata");
    fireEvent.click(screen.getByRole("button", { name: "Conferma nuovi dati" }));
    await waitFor(() => expect(f.writes).toHaveLength(1));
    expect(f.writes[0]).toEqual({ name: { expected: "Alice", value: "Alice aggiornata" }, phone: { expected: "3331111111", value: "+393332222222" }, phoneVerificationId: "profile-phone-proof" });
  });

  it("riconcilia il profilo dopo una risposta persa senza cambiare la precondizione della prova", async () => {
    const f = fixture(true); f.state.lostResponse = true;
    renderDom(<FoodProfileShell />); await ready();
    fireEvent.change(screen.getByRole("textbox", { name: /Telefono/i }), { target: { value: "+393332222222" } });
    fireEvent.click(screen.getByRole("button", { name: "Ricevi il codice su WhatsApp" }));
    fireEvent.change(await screen.findByLabelText(/Codice di verifica/i), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: /^Verifica codice$/i }));
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Verifica codice$/i })).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Conferma nuovi dati" }));
    await waitFor(() => expect(f.state.profile.phone).toBe("+393332222222"));
    await waitFor(() => expect(screen.queryAllByRole("button", { name: /Riprova/i }).length > 0 || f.state.profileReads > 1).toBe(true));
    const retry = screen.queryAllByRole("button", { name: /Riprova/i })[0]; if (retry) fireEvent.click(retry);
    await waitFor(() => expect(f.state.profileReads).toBeGreaterThan(1));
    expect(f.writes).toEqual([{ phone: { expected: "3331111111", value: "+393332222222" }, phoneVerificationId: "profile-phone-proof" }]);
    expect(f.verificationRequests).toHaveLength(1);
  });

  it("presenta sei sezioni indipendenti e conserva fedeltà e logout senza preferenze alimentari", async () => {
    fixture(); renderDom(<FoodProfileShell />); await ready();
    for (const name of ["Dati personali", "Fedeltà e vantaggi", "Abbonamento", "Notifiche e comunicazioni", "Dati di fatturazione", "Accesso e account"]) {
      expect([...document.querySelectorAll("summary")].some(element => element.textContent?.includes(name)), name).toBe(true);
    }
    openSection("Fedeltà e vantaggi"); openSection("Accesso e account");
    expect(screen.queryByText("Preferenze alimentari esistenti")).toBeNull();
    expect(document.getElementById("preferenze-alimentari")).toBeNull();
    expect(await screen.findByText("Punti disponibili")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Effettua il log out" })).toBeTruthy();
    expect(document.querySelectorAll("details[open]").length).toBeGreaterThanOrEqual(2);
  });

  it("conferma insieme i campi personali cambiati, senza salvare al blur né richiedere la nascita", async () => {
    const f = fixture(); renderDom(<FoodProfileShell />); await ready();
    const name = screen.getByRole<HTMLInputElement>("textbox", { name: /^Nome$/i });
    const phone = screen.getByRole<HTMLInputElement>("textbox", { name: /Telefono/i });
    expect(name.readOnly).toBe(false);
    expect(phone.readOnly).toBe(false);
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: /^Email$/i }).readOnly).toBe(true);
    fireEvent.change(name, { target: { value: "Alice aggiornata" } }); fireEvent.blur(name);
    fireEvent.change(phone, { target: { value: "3332222222" } }); fireEvent.blur(phone);
    expect(f.writes).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Conferma nuovi dati" }));
    await waitFor(() => expect(f.state.profile.phone).toBe("3332222222"));
    expect(f.writes).toEqual([{ name: { expected: "Alice", value: "Alice aggiornata" }, phone: { expected: "3331111111", value: "3332222222" } }]);
    expect(f.state.profile.birthDate).toBeNull();
    expect(f.state.profile.email).toBe("alice@example.test");
  });

  it("accoda le modifiche locali senza sostituire l'editor con la risposta precedente", async () => {
    const f = fixture(); const gate = deferred(); f.state.patchGate = gate.promise;
    renderDom(<FoodProfileShell />); await ready();
    const name = screen.getByRole<HTMLInputElement>("textbox", { name: /^Nome$/i });
    fireEvent.change(name, { target: { value: "Prima modifica" } }); fireEvent.blur(name); fireEvent.click(screen.getByRole("button", { name: "Conferma nuovi dati" }));
    await waitFor(() => expect(f.writes).toHaveLength(1));
    const confirm = screen.getByRole<HTMLButtonElement>("button", { name: "Conferma nuovi dati" });
    expect(confirm.disabled).toBe(true);
    fireEvent.click(confirm);
    expect(f.writes).toHaveLength(1);
    fireEvent.change(name, { target: { value: "Seconda modifica" } }); fireEvent.blur(name); fireEvent.click(screen.getByRole("button", { name: "Conferma nuovi dati" }));
    expect(name.value).toBe("Seconda modifica"); gate.release();
    await waitFor(() => expect(f.state.profile.name).toBe("Seconda modifica"));
    expect(name.value).toBe("Seconda modifica");
    expect(f.writes).toHaveLength(2);
  });

  it("una bozza successiva non confermata resta locale dopo il salvataggio precedente", async () => {
    const f = fixture(); const gate = deferred(); f.state.patchGate = gate.promise;
    renderDom(<FoodProfileShell />); await ready();
    const name = screen.getByRole<HTMLInputElement>("textbox", { name: /^Nome$/i });
    fireEvent.change(name, { target: { value: "Confermato" } });
    fireEvent.click(screen.getByRole("button", { name: "Conferma nuovi dati" }));
    await waitFor(() => expect(f.writes).toHaveLength(1));
    fireEvent.change(name, { target: { value: "Bozza successiva" } }); fireEvent.blur(name);
    gate.release();
    await waitFor(() => expect(f.state.profile.name).toBe("Confermato"));
    expect(name.value).toBe("Bozza successiva");
    expect(f.writes).toHaveLength(1);
    expect(screen.queryByText("Modifiche salvate.")).toBeNull();
  });

  it("preserva un campo indipendente aggiornato altrove e rifiuta atomicamente una conferma in conflitto", async () => {
    const f = fixture(); renderDom(<FoodProfileShell />); await ready();
    const name = screen.getByRole<HTMLInputElement>("textbox", { name: /^Nome$/i });
    const phone = screen.getByRole<HTMLInputElement>("textbox", { name: /Telefono/i });
    fireEvent.change(name, { target: { value: "Nome locale" } });
    f.state.profile.phone = "3339999999";
    fireEvent.click(screen.getByRole("button", { name: "Conferma nuovi dati" }));
    await waitFor(() => expect(phone.value).toBe("3339999999"));
    expect(f.writes[0]).toEqual({ name: { expected: "Alice", value: "Nome locale" } });
    fireEvent.change(name, { target: { value: "Nome non salvato" } });
    fireEvent.change(phone, { target: { value: "3332222222" } });
    f.state.profile.phone = "3338888888";
    fireEvent.click(screen.getByRole("button", { name: "Conferma nuovi dati" }));
    await screen.findByRole("alert");
    expect(f.state.profile.name).toBe("Nome locale");
    expect(f.state.profile.phone).toBe("3338888888");
    expect(name.value).toBe("Nome non salvato");
    expect(phone.value).toBe("3332222222");
  });

  it("non invia dati personali quando un campo obbligatorio è vuoto", async () => {
    const f = fixture(); renderDom(<FoodProfileShell />); await ready();
    fireEvent.change(screen.getByRole("textbox", { name: /^Nome$/i }), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Conferma nuovi dati" }));
    expect(f.writes).toHaveLength(0);
  });

  it("un conflitto remoto conserva l'ultima bozza e non acquisisce silenziosamente un nuovo expected", async () => {
    const f = fixture(); const gate = deferred(); f.state.patchGate = gate.promise;
    renderDom(<FoodProfileShell />); await ready();
    const name = screen.getByRole<HTMLInputElement>("textbox", { name: /^Nome$/i });
    fireEvent.change(name, { target: { value: "Prima locale" } }); fireEvent.blur(name); fireEvent.click(screen.getByRole("button", { name: "Conferma nuovi dati" }));
    await waitFor(() => expect(f.writes).toHaveLength(1));
    fireEvent.change(name, { target: { value: "Seconda locale" } }); fireEvent.blur(name); fireEvent.click(screen.getByRole("button", { name: "Conferma nuovi dati" }));
    f.state.forceConflict = true; gate.release();
    await screen.findByRole("alert");
    expect(name.value).toBe("Seconda locale");
    expect(f.state.profile.name).toBe("Nome remoto");
    expect(f.writes).toHaveLength(1);
  });

  it("riconcilia una risposta persa dopo commit prima di un nuovo invio", async () => {
    const f = fixture(); f.state.lostResponse = true;
    renderDom(<FoodProfileShell />); await ready();
    const name = screen.getByRole<HTMLInputElement>("textbox", { name: /^Nome$/i });
    fireEvent.change(name, { target: { value: "Alice aggiornata" } }); fireEvent.blur(name); fireEvent.click(screen.getByRole("button", { name: "Conferma nuovi dati" }));
    await waitFor(() => expect(f.state.profile.name).toBe("Alice aggiornata"));
    await waitFor(() => expect(screen.queryAllByRole("button", { name: /Riprova/i }).length > 0 || f.state.profileReads > 1).toBe(true));
    const retry = screen.queryAllByRole("button", { name: /Riprova/i })[0]; if (retry) fireEvent.click(retry);
    await waitFor(() => expect(f.state.profileReads).toBeGreaterThan(1));
    expect(name.value).toBe("Alice aggiornata");
    const calls = f.fetcher.mock.calls.filter(([url]) => String(url) === `${base}/customer-profile`);
    const firstWrite = calls.findIndex(([, init]) => init?.method === "PATCH");
    expect(calls.slice(firstWrite + 1).some(([, init]) => !init?.method || init.method === "GET")).toBe(true);
  });

  it("conferma il compleanno con consenso separato per sede e permette successive modifiche", async () => {
    const f = fixture(); renderDom(<FoodProfileShell />); await ready();
    const name = screen.getByRole<HTMLInputElement>("textbox", { name: /^Nome$/i });
    const birth = screen.getByLabelText<HTMLInputElement>("Compleanno (GG/MM)");
    expect(birth.readOnly).toBe(false);
    const platform = screen.getByLabelText<HTMLInputElement>("Autorizzo PizzaOS a usare il mio compleanno");
    const store = screen.getByLabelText<HTMLInputElement>("Autorizzo questa pizzeria a usare il mio compleanno");
    expect(platform.checked).toBe(false);
    expect(store.checked).toBe(false);
    fireEvent.change(name, { target: { value: "Alice compleanno" } });
    fireEvent.change(birth, { target: { value: "29/02" } }); fireEvent.blur(birth); fireEvent.click(store);
    expect(f.state.profile.birthDate).toBeNull();
    expect(f.writes).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Conferma nuovi dati" }));
    await waitFor(() => expect(f.state.profile.birthDate).toBe("29/02"));
    expect(f.writes).toEqual([{ name: { expected: "Alice", value: "Alice compleanno" }, birthDate: { expected: null, value: "29/02" }, birthdayStores: { expected: [], value: ["store-a"] } }]);
    expect(screen.getByLabelText<HTMLInputElement>("Compleanno (GG/MM)").readOnly).toBe(false);
    fireEvent.change(name, { target: { value: "Alice dopo conferma" } });
    fireEvent.click(screen.getByRole("button", { name: "Conferma nuovi dati" }));
    await waitFor(() => expect(f.state.profile.name).toBe("Alice dopo conferma"));
    expect(f.writes[1]).toEqual({ name: { expected: "Alice compleanno", value: "Alice dopo conferma" } });
  });

  it("corregge il giorno con consenso PizzaOS senza iscrivere la sede o abilitare il marketing", async () => {
    const f = fixture();
    f.state.profile = { ...f.state.profile, birthDate: "29/02", birthdayForPizzaOS: true };
    renderDom(<FoodProfileShell />); await ready();
    expect(screen.getByLabelText<HTMLInputElement>("Autorizzo PizzaOS a usare il mio compleanno").checked).toBe(true);
    expect(screen.getByLabelText<HTMLInputElement>("Autorizzo questa pizzeria a usare il mio compleanno").checked).toBe(false);
    fireEvent.change(screen.getByLabelText("Compleanno (GG/MM)"), { target: { value: "01/03" } });
    fireEvent.click(screen.getByRole("button", { name: "Conferma nuovi dati" }));
    await waitFor(() => expect(f.state.profile.birthDate).toBe("01/03"));
    expect(f.writes).toEqual([{ birthDate: { expected: "29/02", value: "01/03" } }]);
    expect(f.fetcher.mock.calls.some(([url, init]) => String(url).endsWith("/customer-communications") && init?.method === "PATCH")).toBe(false);
  });

  it("al cambio sede mostra il consenso corretto e riconcilia la risposta persa senza perdere l'altra sede", async () => {
    const f = fixture();
    f.state.profile = { ...f.state.profile, birthDate: "29/02", birthdayStores: ["store-a"] };
    renderDom(<FoodProfileShell />); await ready();
    const store = () => screen.getByLabelText<HTMLInputElement>("Autorizzo questa pizzeria a usare il mio compleanno");
    expect(store().checked).toBe(true);
    fireEvent.change(screen.getByRole("combobox", { name: "Sede" }), { target: { value: "store-b" } });
    await waitFor(() => expect(store().checked).toBe(false));
    fireEvent.click(store());
    f.state.lostResponse = true;
    const before = f.state.profileReads;
    fireEvent.click(screen.getByRole("button", { name: "Conferma nuovi dati" }));
    await waitFor(() => expect(screen.queryAllByRole("button", { name: /Riprova/i }).length > 0 || f.state.profileReads > before).toBe(true));
    const retry = screen.queryAllByRole("button", { name: /Riprova/i })[0]; if (retry) fireEvent.click(retry);
    await waitFor(() => expect(f.state.profileReads).toBeGreaterThan(before));
    expect(f.writes).toEqual([{ birthdayStores: { expected: ["store-a"], value: ["store-a", "store-b"] } }]);
    expect(store().checked).toBe(true);
  });

  it("non ripristina il consenso revocato quando una lettura precedente arriva dopo la conferma", async () => {
    const f = fixture();
    f.state.profile = { ...f.state.profile, birthDate: "29/02", birthdayForPizzaOS: true, birthdayStores: ["store-a"] };
    renderDom(<FoodProfileShell />); await ready();
    const gate = deferred(); f.state.readGate = gate.promise;
    window.dispatchEvent(new Event("focus"));
    await waitFor(() => expect(f.state.profileReads).toBeGreaterThan(1));
    const platform = screen.getByRole<HTMLInputElement>("checkbox", { name: "Autorizzo PizzaOS a usare il mio compleanno" });
    fireEvent.click(platform);
    fireEvent.click(screen.getByRole("button", { name: "Conferma nuovi dati" }));
    await waitFor(() => expect(f.state.profile.birthdayForPizzaOS).toBe(false));
    gate.release();
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(platform.checked).toBe(false);
  });

  it("una rilettura tardiva dopo focus non sostituisce una bozza personale iniziata nel frattempo", async () => {
    const f = fixture(); renderDom(<FoodProfileShell />); await ready();
    const gate = deferred(); f.state.readGate = gate.promise; f.state.profile.name = "Nome remoto";
    window.dispatchEvent(new Event("focus"));
    await waitFor(() => expect(f.state.profileReads).toBeGreaterThan(1));
    const name = screen.getByRole<HTMLInputElement>("textbox", { name: /^Nome$/i });
    fireEvent.change(name, { target: { value: "Bozza locale" } }); gate.release();
    await waitFor(() => expect(name.value).toBe("Bozza locale"));
    expect(f.writes).toHaveLength(0);
  });

  it("non invia la modifica accodata dopo lo smontaggio della schermata", async () => {
    const f = fixture(); const gate = deferred(); f.state.patchGate = gate.promise;
    renderDom(<FoodProfileShell />); await ready();
    const name = screen.getByRole<HTMLInputElement>("textbox", { name: /^Nome$/i });
    fireEvent.change(name, { target: { value: "Prima locale" } }); fireEvent.blur(name); fireEvent.click(screen.getByRole("button", { name: "Conferma nuovi dati" }));
    await waitFor(() => expect(f.writes).toHaveLength(1));
    fireEvent.change(name, { target: { value: "Seconda locale" } }); fireEvent.blur(name); fireEvent.click(screen.getByRole("button", { name: "Conferma nuovi dati" }));
    cleanupDom(); gate.release();
    await waitFor(() => expect(f.state.profile.name).toBe("Prima locale"));
    await Promise.resolve();
    expect(f.writes).toHaveLength(1);
  });

  it("salva un profilo fiscale privato completo senza generare richieste o documenti", async () => {
    const f = fixture(); renderDom(<FoodProfileShell />); await ready(); openSection("Dati di fatturazione");
    const fields = [
      [/Nome.*cognome|Intestatario|Ragione sociale/i, "Alice Rossi"],
      [/Codice fiscale/i, "RSSLCU80A01H501A"],
      [/^Indirizzo$/i, "Via Roma 1"],
      [/CAP/i, "00100"],
      [/Città|Comune/i, "Roma"],
      [/Provincia/i, "RM"]
    ] as const;
    for (const [label, value] of fields) {
      const field = screen.getByRole<HTMLInputElement>("textbox", { name: label });
      fireEvent.change(field, { target: { value } }); fireEvent.blur(field);
    }
    await waitFor(() => expect(f.state.profile.billing).toMatchObject({ kind: "private", name: "Alice Rossi", taxCode: "RSSLCU80A01H501A", address: "Via Roma 1", postalCode: "00100", city: "Roma", province: "RM" }));
    expect(f.fetcher.mock.calls.some(([url]) => /invoice|fattura|fiscal-document/.test(String(url)))).toBe(false);
  });

  it("copia un coupon senza alterare il carrello o applicarlo automaticamente", async () => {
    const f = fixture(); const writeText = vi.fn<(value: string) => Promise<void>>(async () => undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    renderDom(<FoodProfileShell />); await ready(); openSection("Fedeltà e vantaggi");
    await screen.findByText("PERSONALE");
    fireEvent.click(screen.getByRole("button", { name: /Copia.*codice/i }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("PERSONALE"));
    expect(f.fetcher.mock.calls.some(([url, init]) => /\/(?:quote|checkouts|cart)(?:\/|$)/.test(String(url)) && ["POST", "PUT"].includes(init?.method ?? ""))).toBe(false);
  });

  it("salva le preferenze promozionali per la sede selezionata senza attivare altre preferenze", async () => {
    const f = fixture(); window.history.replaceState(null, "", "/ordina/profilo?sede=store-b");
    renderDom(<FoodProfileShell />); await ready(); openSection("Notifiche e comunicazioni");
    const email = await screen.findByRole<HTMLInputElement>("checkbox", { name: /offerte.*email|email.*offerte|email promozionali/i });
    expect(email.checked).toBe(false); fireEvent.click(email);
    await waitFor(() => expect(f.state.preferences["store-b"]?.email).toBe(true));
    expect(f.state.preferences["store-b"]?.push).toBe(false);
    expect(f.fetcher.mock.calls.some(([url, init]) => String(url) === `${base}/stores/store-b/customer-communications` && init?.method === "PATCH")).toBe(true);
  });

  it("l'ospite riceve accesso senza richieste ai dati personali", async () => {
    const f = fixture(); f.state.guest = true;
    renderDom(<FoodProfileShell />);
    expect(await screen.findByRole("link", { name: /Accedi/i })).toBeTruthy();
    expect(f.state.profileReads).toBe(0);
    expect(f.writes).toHaveLength(0);
  });

  it("protegge una bozza personale dall'uscita e rimuove il guard allo smontaggio", async () => {
    fixture(); renderDom(<FoodProfileShell />); await ready();
    fireEvent.change(screen.getByRole("textbox", { name: /^Nome$/i }), { target: { value: "Bozza locale" } });
    const leaving = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(leaving);
    expect(leaving.defaultPrevented).toBe(true);
    cleanupDom();
    const after = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(after);
    expect(after.defaultPrevented).toBe(false);
  });

  it("un cambio sede rifiutato conserva le preferenze non salvate della sede corrente", async () => {
    const f = fixture(); const original = f.fetcher.getMockImplementation(); if (!original) throw new Error("Missing fixture transport");
    f.fetcher.mockImplementation(async (input, init) => String(input).endsWith("/customer-communications") && init?.method === "PATCH"
      ? reply({ code: "service_unavailable", message: "Salvataggio non disponibile." }, 503) : original(input, init));
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    try {
      renderDom(<FoodProfileShell />); await ready(); openSection("Notifiche e comunicazioni");
      const email = await screen.findByRole<HTMLInputElement>("checkbox", { name: "Offerte via email" }); fireEvent.click(email);
      await screen.findByText("Salvataggio non disponibile.");
      const select = screen.getByRole<HTMLSelectElement>("combobox", { name: "Sede" }); fireEvent.change(select, { target: { value: "store-b" } });
      expect(confirm).toHaveBeenCalled(); expect(select.value).toBe("store-a"); expect(email.checked).toBe(true);
      expect(f.state.preferences["store-a"]?.email).toBe(false);
    } finally { confirm.mockRestore(); }
  });
});
