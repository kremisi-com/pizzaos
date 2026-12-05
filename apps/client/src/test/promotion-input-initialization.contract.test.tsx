import { act, useLayoutEffect } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { cleanupDom, domFireEvent, domScreen, domWaitFor, renderDom } from "@pizzaos/testing";
import type { LoyaltyWallet, PromotionsApi } from "@pizzaos/domain";
import { PromotionSelectionPanel, type PromotionSelectionProps } from "../features/promotions";

const typedImmediately = "  venti , dieci, fisso  ";
const program = { enabled: true, pointsPerEuro: 1, rewardPoints: 100, rewardCents: 500, revision: 1 };
function EarlyInput(props: PromotionSelectionProps) {
  useLayoutEffect(() => {
    // L'input arriva nel commit iniziale, prima degli effetti passivi del pannello.
    domFireEvent.change(domScreen.getByLabelText("Codici coupon"), { target: { value: typedImmediately } });
  }, []);
  return <PromotionSelectionPanel {...props} />;
}
afterEach(() => { cleanupDom(); vi.unstubAllGlobals(); });

it("conserva il coupon digitato prima degli effetti iniziali e del wallet, applica il testo normalizzato e riallinea solo sui cambi espliciti", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  let resolveWallet!: (value: LoyaltyWallet) => void;
  const pendingWallet = new Promise<LoyaltyWallet>(resolve => { resolveWallet = resolve; });
  const wallet = vi.fn<PromotionsApi["wallet"]>().mockReturnValueOnce(pendingWallet).mockResolvedValue({ storeId: "store-b", program, balancePoints: 150, heldPoints: 0, availablePoints: 150, movements: [] });
  const api: PromotionsApi = { configuration: vi.fn(), saveProgram: vi.fn(), saveCoupon: vi.fn(), wallet };
  const applied = vi.fn(); const changed = vi.fn();
  const view = renderDom(<EarlyInput api={api} storeId="store-a" onChange={changed} onApply={applied} />);
  expect(domScreen.getByLabelText("Codici coupon")).toHaveProperty("value", typedImmediately);
  await domWaitFor(() => expect(wallet).toHaveBeenCalledWith("store-a"));
  await act(async () => { resolveWallet({ storeId: "store-a", program, balancePoints: 150, heldPoints: 0, availablePoints: 150, movements: [] }); await pendingWallet; });
  expect(domScreen.getByLabelText("Codici coupon")).toHaveProperty("value", typedImmediately);
  domFireEvent.click(domScreen.getByRole("button", { name: "Applica coupon" }));
  expect(applied).toHaveBeenCalledTimes(1); expect(applied).toHaveBeenCalledWith({ couponCodes: ["VENTI", "DIECI", "FISSO"], redeemReward: false });
  view.rerender(<EarlyInput api={api} storeId="store-a" selection={{ couponCodes: ["NUOVA"], redeemReward: false }} onChange={changed} onApply={applied} />);
  expect(domScreen.getByLabelText("Codici coupon")).toHaveProperty("value", "NUOVA");
  domFireEvent.change(domScreen.getByLabelText("Codici coupon"), { target: { value: "Modifica locale precedente" } });
  view.rerender(<EarlyInput api={api} storeId="store-b" selection={{ couponCodes: ["SEDEB"], redeemReward: false }} onChange={changed} onApply={applied} />);
  expect(domScreen.getByLabelText("Codici coupon")).toHaveProperty("value", "SEDEB"); expect(applied).toHaveBeenCalledTimes(1);
});
