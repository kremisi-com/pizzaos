// Profile acceptance through public HTTP transports; no implementation details inspected.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanupDom, domFireEvent as fireEvent, domScreen as screen, domWaitFor as waitFor, renderDom } from "@pizzaos/testing";
import { FoodProfileShell } from "../composition/food-profile-shell";

vi.mock("../features/menu", () => ({ useMenuPreferences: () => ({}), FoodPreferenceEditor: () => <div>Preferenze alimentari</div> }));
const base = "/api/pilot/v1/pilot";
const program = { enabled: true, pointsPerEuro: 1, rewardPoints: 100, rewardCents: 500, revision: 1 };
function response(data: unknown, status = 200) { return new Response(JSON.stringify(data), { status }); }
function fixture() {
  const state = { phone: "3331111111", failSave: false };
  const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    if (path === `${base}/session`) return response({ actor: { id: "alice", name: "Alice", email: "alice@example.test" }, superadmin: false, storeIds: [] });
    if (path === `${base}/stores`) return response([{ id: "store-a", name: "Sede Centro" }, { id: "verifica-online", name: "Sede Nord" }]);
    if (path === `${base}/customer-profile`) {
      if (init?.method === "PATCH") {
        if (state.failSave) return response({ code: "service_unavailable", message: "Salvataggio telefono non disponibile. Riprova." }, 503);
        const body: unknown = JSON.parse(String(init.body));
        if (!body || typeof body !== "object" || !("phone" in body) || !body.phone || typeof body.phone !== "object" || !("value" in body.phone) || typeof body.phone.value !== "string") throw new Error("Invalid contact request");
        state.phone = body.phone.value;
      }
      return response({ name: "Alice", email: "alice@example.test", phone: state.phone, birthDate: null, billing: null });
    }
    if (path.endsWith("/customer-coupons") || path.endsWith("/customer-plans") || path.endsWith("/offers/awards")) return response([]);
    if (path.endsWith("/customer-membership?expectedActorId=alice")) return response(null);
    if (path.endsWith("/customer-communications")) return response({ customerId: "alice", storeId: path.split("/").at(-2), version: 1, eligible: false, email: false, push: false });
    if (/\/stores\/(store-a|verifica-online)\/loyalty$/.test(path)) return response({ storeId: path.includes("verifica-online") ? "verifica-online" : "store-a", program, balancePoints: 170, heldPoints: 20, availablePoints: 150, movements: [] });
    throw new Error(`Unexpected request: ${path}`);
  });
  vi.stubGlobal("fetch", fetcher);
  return { state, fetcher };
}
afterEach(() => { cleanupDom(); vi.unstubAllGlobals(); window.localStorage.clear(); window.history.replaceState(null, "", "/"); });

describe("profilo contatto e fedeltà: contratto indipendente", () => {
  it("nasconde le preferenze e conserva il logout, legge il telefono salvato e il wallet della sede richiesta", async () => {
    const f = fixture();
    window.history.replaceState(null, "", "/ordina/profilo?sede=verifica-online");
    renderDom(<FoodProfileShell />);
    await waitFor(() => expect(screen.getByRole<HTMLInputElement>("textbox", { name: /Telefono/ }).value).toBe("3331111111"));
    expect(await screen.findByRole("link", { name: "Privacy La Pizza Speciale" })).toBeTruthy();
    expect(screen.queryByText("Preferenze alimentari")).toBeNull();
    expect(screen.getByRole("link", { name: "Privacy Policy PizzaOS" }).getAttribute("href")).toBe("/privacy/pizzaos.pdf");
    expect(screen.getByRole("button", { name: "Effettua il log out" })).toBeTruthy();
    expect(screen.getAllByText("Saldo punti").length).toBeGreaterThan(0);
    expect(screen.getByText("Punti impegnati")).toBeTruthy();
    expect(screen.getByText("Punti disponibili")).toBeTruthy();
    expect(f.fetcher.mock.calls.some(([path]) => String(path) === `${base}/stores/verifica-online/loyalty`)).toBe(true);
    expect(screen.queryByLabelText("Codici coupon")).toBeNull();
  });

  it("salva il telefono modificato solo alla conferma", async () => {
    const f = fixture();
    renderDom(<FoodProfileShell />);
    await waitFor(() => expect(screen.getByRole<HTMLInputElement>("textbox", { name: /Telefono/ }).value).toBe("3331111111"));
    fireEvent.change(screen.getByRole("textbox", { name: /Telefono/ }), { target: { value: "3332222222" } });
    fireEvent.blur(screen.getByRole("textbox", { name: /Telefono/ }));
    fireEvent.click(screen.getByRole("button", { name: "Conferma nuovi dati" }));
    await waitFor(() => expect(f.state.phone).toBe("3332222222"));
    const save = f.fetcher.mock.calls.find(([path, init]) => String(path) === `${base}/customer-profile` && init?.method === "PATCH");
    expect(save?.[1]?.body).toBe(JSON.stringify({ phone: { expected: "3331111111", value: "3332222222" } }));
    expect(await screen.findByText("Modifiche salvate.")).toBeTruthy();
  });

  it("il fallimento del salvataggio conserva la modifica e consente di riprovare", async () => {
    const f = fixture(); f.state.failSave = true;
    renderDom(<FoodProfileShell />);
    await waitFor(() => expect(screen.getByRole<HTMLInputElement>("textbox", { name: /Telefono/ }).value).toBe("3331111111"));
    fireEvent.change(screen.getByRole("textbox", { name: /Telefono/ }), { target: { value: "3332222222" } });
    fireEvent.blur(screen.getByRole("textbox", { name: /Telefono/ }));
    fireEvent.click(screen.getByRole("button", { name: "Conferma nuovi dati" }));
    await screen.findByRole("alert");
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: /Telefono/ }).value).toBe("3332222222");
    expect(f.state.phone).toBe("3331111111");
    f.state.failSave = false;
    fireEvent.click(screen.getByRole("button", { name: /^Riprova$/ }));
    await waitFor(() => expect(f.state.phone).toBe("3332222222"));
  });
});
