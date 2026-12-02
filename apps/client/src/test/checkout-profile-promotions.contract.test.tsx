import { afterEach, describe, expect, it, vi } from "vitest";
import type { LoyaltyWallet, PromotionsApi } from "@pizzaos/domain";
import { cleanupDom, renderDom, domScreen as screen, domFireEvent as fireEvent, domWaitFor as waitFor } from "@pizzaos/testing";
import { PromotionSelectionPanel, PromotionWalletPanel } from "../features/promotions";

const program = { enabled: true, pointsPerEuro: 1, rewardPoints: 100, rewardCents: 500, revision: 1 };
function wallet(points = 50): LoyaltyWallet {
  return { storeId: "store-a", program, balancePoints: points + 20, heldPoints: 20, availablePoints: points, movements: [] };
}
function api(): PromotionsApi {
  return { configuration: vi.fn(), saveProgram: vi.fn(), saveCoupon: vi.fn(), wallet: vi.fn().mockResolvedValue(wallet()) };
}
afterEach(cleanupDom);

describe("coupon compatti e dettagli fedeltà nel profilo: contratto", () => {
  it("il checkout offre solo i codici senza saldo, regole o premio non disponibile", async () => {
    const service = api();
    renderDom(<PromotionSelectionPanel api={service} storeId="store-a" onChange={vi.fn()} />);
    await waitFor(() => expect(service.wallet).toHaveBeenCalledWith("store-a"));
    expect(screen.getByLabelText("Codici coupon")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Applica coupon" })).toBeTruthy();
    for (const phrase of [/Saldo punti/, /Punti impegnati/, /Punti disponibili/, /Nessuna scadenza/, /Movimenti punti/, /Il premio sarà selezionabile/]) expect(screen.queryByText(phrase)).toBeNull();
    expect(screen.queryByRole("checkbox", { name: /Usa premio fedeltà/ })).toBeNull();
    expect(screen.getByRole("link", { name: /profilo/i }).getAttribute("href")).toBe("/ordina/profilo?sede=store-a");
  });

  it("il premio disponibile resta selezionabile senza visualizzare il wallet", async () => {
    const service = api();
    vi.mocked(service.wallet).mockResolvedValue(wallet(150));
    const changed = vi.fn();
    renderDom(<PromotionSelectionPanel api={service} storeId="store-a" selection={{ couponCodes: ["PIZZA"], redeemReward: false }} onChange={changed} />);
    fireEvent.click(await screen.findByRole("checkbox", { name: /Usa premio fedeltà/ }));
    expect(changed).toHaveBeenLastCalledWith({ couponCodes: ["PIZZA"], redeemReward: true });
    expect(screen.queryByText(/Saldo punti/)).toBeNull();
  });

  it("un premio selezionato resta rimovibile quando i punti non bastano più", async () => {
    const changed = vi.fn();
    renderDom(<PromotionSelectionPanel api={api()} storeId="store-a" selection={{ couponCodes: [], redeemReward: true }} onChange={changed} />);
    const reward = await screen.findByRole<HTMLInputElement>("checkbox", { name: /Usa premio fedeltà/ });
    expect(reward.disabled).toBe(false);
    fireEvent.click(reward);
    expect(changed).toHaveBeenLastCalledWith({ couponCodes: [], redeemReward: false });
  });

  it("il refresh conserva la digitazione e invalida il preventivo quando cambiano i punti", async () => {
    const service = api();
    const terms = vi.fn();
    const changed = vi.fn();
    const mounted = renderDom(<PromotionSelectionPanel api={service} storeId="store-a" refreshVersion={0} onTermsChange={terms} onChange={changed} />);
    await waitFor(() => expect(service.wallet).toHaveBeenCalledTimes(1));
    fireEvent.change(screen.getByLabelText("Codici coupon"), { target: { value: " venti, DIECI " } });
    vi.mocked(service.wallet).mockResolvedValue(wallet(150));
    mounted.rerender(<PromotionSelectionPanel api={service} storeId="store-a" refreshVersion={1} onTermsChange={terms} onChange={changed} />);
    await waitFor(() => expect(terms).toHaveBeenCalledTimes(1));
    expect(screen.getByLabelText<HTMLInputElement>("Codici coupon").value).toBe(" venti, DIECI ");
    fireEvent.click(screen.getByRole("button", { name: "Applica coupon" }));
    expect(changed).toHaveBeenLastCalledWith({ couponCodes: ["VENTI", "DIECI"], redeemReward: false });
  });

  it("il pannello profilo presenta dati autorevoli senza inserimento coupon o riscatto", async () => {
    const service = api();
    renderDom(<PromotionWalletPanel api={service} storeId="store-a" />);
    await screen.findByText("Saldo punti");
    expect(screen.getByText("Punti impegnati")).toBeTruthy();
    expect(screen.getByText("Punti disponibili")).toBeTruthy();
    for (const value of ["70", "20", "50"]) expect(screen.getByText(value)).toBeTruthy();
    expect(document.body.textContent).toContain("Nessuna scadenza punti");
    expect(screen.queryByLabelText("Codici coupon")).toBeNull();
    expect(screen.queryByRole("checkbox", { name: /Usa premio fedeltà/ })).toBeNull();
  });

  it("il pannello profilo mostra errore di lettura senza inventare un saldo", async () => {
    const service = api();
    vi.mocked(service.wallet).mockRejectedValue(new Error("Offline"));
    renderDom(<PromotionWalletPanel api={service} storeId="store-a" />);
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.queryByText("Saldo punti")).toBeNull();
  });
});
