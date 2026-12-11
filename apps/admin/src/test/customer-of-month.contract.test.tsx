import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CustomerMarketingApi, CustomerOfMonthConfiguration, PromotionCoupon, StorePromotion } from "@pizzaos/domain";
import { cleanupDom, domFireEvent as fireEvent, domScreen as screen, domWaitFor as waitFor, renderDom } from "@pizzaos/testing";
import { CustomerOfMonthEditor } from "../features/customer-marketing";

const initial: CustomerOfMonthConfiguration = {
  enabled: false, reward: null, title: "", body: "", validityDays: 14, sendTime: "10:00"
};
const draft = { title: "Menu del mese", caption: "", description: "", productId: "menu", imageId: null,
  imagePosition: { x: .5, y: .5 }, offer: { kind: "price" as const, value: 500 }, startsAt: null, endsAt: null, inHome: false };
const reserved: StorePromotion = { id: "reserved", storeId: "store-a", draft, published: { ...draft, audience: "monthly-award" },
  createdAt: "2030-01-01T10:00:00Z", revision: 1, suspended: false };
const coupon: PromotionCoupon = { id: "coupon", code: "PREMIO", kind: "fixed", value: 500, active: true,
  public: false, revision: 1, startsAt: null, endsAt: null, minimumCents: 0, productIds: [], globalLimit: null, perCustomerLimit: null };
function fixture(value = initial) {
  let saved = { ...value };
  const api = {
    customerOfMonth: vi.fn<NonNullable<CustomerMarketingApi["customerOfMonth"]>>(async () => structuredClone(saved)),
    saveCustomerOfMonth: vi.fn<NonNullable<CustomerMarketingApi["saveCustomerOfMonth"]>>(async (_storeId, change) => {
      for (const [key, field] of Object.entries(change)) Object.assign(saved, { [key]: field.value });
      return structuredClone(saved);
    }),
  };
  return { api, onSaved: vi.fn(), setSaved: (value: CustomerOfMonthConfiguration) => { saved = structuredClone(value); } };
}
const title = () => screen.getByLabelText<HTMLInputElement>("Titolo notifica cliente del mese");
const toggle = () => screen.getByLabelText<HTMLInputElement>("Cliente del mese attivo");
function editTitle(value: string) { fireEvent.change(title(), { target: { value } }); fireEvent.blur(title()); }
afterEach(cleanupDom);

describe("cliente del mese in Marketing", () => {
  it("offre coupon modello e promozioni riservate pubblicate e invia campi con precondizioni separate", async () => {
    const f = fixture();
    renderDom(<CustomerOfMonthEditor api={f.api} storeId="store-a" initial={initial}
      coupons={[coupon, { ...coupon, id: "personal", code: "PERSONALE", customerIds: ["alice"] }]}
      offers={[reserved, { ...reserved, id: "public", published: { ...draft, title: "Menu pubblico" } },
        { ...reserved, id: "suspended", suspended: true, published: { ...draft, title: "Menu sospeso", audience: "monthly-award" } }]}
      onSaved={f.onSaved} />);
    expect(toggle().disabled).toBe(true);
    expect(screen.getByRole("option", { name: "PREMIO" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "Menu del mese" })).toBeTruthy();
    expect(screen.queryByRole("option", { name: "PERSONALE" })).toBeNull();
    expect(screen.queryByRole("option", { name: "Menu pubblico" })).toBeNull();
    expect(screen.queryByRole("option", { name: "Menu sospeso" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Premio cliente del mese"), { target: { value: "offer:reserved" } });
    await waitFor(() => expect(f.api.saveCustomerOfMonth).toHaveBeenLastCalledWith("store-a", {
      reward: { expected: null, value: { kind: "offer", templateId: "reserved" } }
    }));
    editTitle("Il tuo premio");
    const body = screen.getByLabelText("Messaggio cliente del mese");
    fireEvent.change(body, { target: { value: "Trovi la promozione nel profilo." } }); fireEvent.blur(body);
    fireEvent.click(toggle());
    await waitFor(() => expect(f.onSaved).toHaveBeenLastCalledWith(expect.objectContaining({
      enabled: true, reward: { kind: "offer", templateId: "reserved" },
      title: "Il tuo premio", body: "Trovi la promozione nel profilo."
    })));
    fireEvent.change(screen.getByLabelText("Premio cliente del mese"), { target: { value: "coupon:coupon" } });
    await waitFor(() => expect(f.api.saveCustomerOfMonth).toHaveBeenLastCalledWith("store-a", {
      reward: { expected: { kind: "offer", templateId: "reserved" }, value: { kind: "coupon", templateId: "coupon" } }
    }));
  });

  it("rilegge dopo risposta persa e adotta la modifica indipendente confermata", async () => {
    const f = fixture();
    f.api.saveCustomerOfMonth.mockImplementationOnce(async () => {
      f.setSaved({ ...initial, title: "Premio disponibile", sendTime: "11:00" });
      throw new TypeError("Risposta persa");
    });
    renderDom(<CustomerOfMonthEditor api={f.api} storeId="store-a" initial={initial} coupons={[]} offers={[]} onSaved={f.onSaved} />);
    editTitle("Premio disponibile");
    fireEvent.click(await screen.findByRole("button", { name: "Riprova salvataggio" }));
    await waitFor(() => expect(f.api.customerOfMonth).toHaveBeenCalledWith("store-a"));
    await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>("Orario assegnazione nel fuso della sede").value).toBe("11:00"));
    expect(f.api.saveCustomerOfMonth).toHaveBeenCalledTimes(1);
  });

  it("scarta la coda della sede precedente dopo il cambio risorsa", async () => {
    const f = fixture();
    let confirm!: (value: CustomerOfMonthConfiguration) => void;
    f.api.saveCustomerOfMonth.mockImplementationOnce(() => new Promise(resolve => { confirm = resolve; }));
    const view = renderDom(<CustomerOfMonthEditor key="store-a" api={f.api} storeId="store-a" initial={initial} coupons={[]} offers={[]} onSaved={f.onSaved} />);
    editTitle("Titolo A");
    editTitle("Bozza accodata");
    view.rerender(<CustomerOfMonthEditor key="store-b" api={f.api} storeId="store-b" initial={{ ...initial, title: "Titolo B" }} coupons={[]} offers={[]} onSaved={f.onSaved} />);
    await act(async () => confirm({ ...initial, title: "Titolo A" }));
    expect(title().value).toBe("Titolo B");
    expect(f.api.saveCustomerOfMonth).toHaveBeenCalledTimes(1);
    expect(f.onSaved).not.toHaveBeenCalled();
  });
});
