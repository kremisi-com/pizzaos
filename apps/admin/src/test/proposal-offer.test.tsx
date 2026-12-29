import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { emptyProposalProfile, type ProposalRecord } from "@pizzaos/domain";
import { Offer } from "../features/restaurant-onboarding/proposal-offer";

afterEach(cleanup);

const proposal: ProposalRecord = {
  id: "proposal", revision: 1, state: "open", recipient: "info@example.test", storeId: "",
  profile: emptyProposalProfile(), message: "", planName: "Grow", expiry: "2027-01-11",
  benefits: ["Sito personalizzato", "Voce storica"],
  terms: {
    plan: "grow", free: 0, unit: "days", start: "", monthly: 9900, tax: "IVA inclusa", activation: 1000,
    discountMonths: 0, discounted: 0, method: "stripe", request: "manual", notes: "Condizioni della sede"
  }
};

it("mantiene solo le funzioni salvate e le condizioni originali anche senza categorie", () => {
  render(<Offer p={proposal} />);
  expect(screen.getByText("Menu e sito")).toBeTruthy();
  const details = within(screen.getByRole("dialog", { hidden: true }));
  expect(details.getByText("Sito personalizzato")).toBeTruthy();
  expect(details.getByText("Voce storica")).toBeTruthy();
  expect(screen.queryByText("Pizza Builder")).toBeNull();
  expect(screen.queryByText(/AI inclusa/)).toBeNull();
  expect(screen.getByText("Condizioni della sede")).toBeTruthy();
  expect(screen.getByText("Automatico con Stripe")).toBeTruthy();
  expect(screen.getByText("Dalla pubblicazione")).toBeTruthy();
  expect(screen.getByText(/10,00 € sul primo pagamento/)).toBeTruthy();
  expect(screen.getByText("99,00 €").closest("ol")?.textContent).toMatch(/^99,00\s€ al mese$/);
});

it("rispetta la categoria salvata anche se il nome esiste nel catalogo di base", () => {
  render(<Offer p={{ ...proposal, benefitCategories: ["Su misura", "Su misura"],
    terms: { ...proposal.terms, free: 1, discountMonths: 1, discounted: 4500 } }} />);
  expect(screen.queryByText("Menu e sito")).toBeNull();
  expect(screen.getByText("Su misura").closest("details")?.querySelectorAll("li")).toHaveLength(2);
  const items = screen.getByText("1 giorno a costo zero").closest("ol")!.querySelectorAll("li");
  expect(Array.from(items, item => item.textContent?.replace(/\s/g, " "))).toEqual([
    "1 giorno a costo zero", "45,00 € al mese per 1 mese", "Poi 99,00 € al mese"
  ]);
});
