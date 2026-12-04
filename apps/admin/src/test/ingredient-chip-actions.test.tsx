import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { IngredientPreparationChip } from "../features/catalog/components/ingredient-preparation";

afterEach(cleanup);

it("apre dal nome e dalla freccia, mantenendo la X come azione distinta", () => {
  const remove = vi.fn();
  const change = vi.fn();
  render(<IngredientPreparationChip name="Mozzarella di bufala D.O.P." value="in_cooking"
    onChange={change} onRemove={remove} removeLabel="Rimuovi mozzarella" />);

  fireEvent.click(screen.getByText("Mozzarella di bufala D.O.P."));
  expect(screen.getByRole("menu", { name: "Preparazione di Mozzarella di bufala D.O.P." })).toBeVisible();
  expect(remove).not.toHaveBeenCalled();
  fireEvent.keyDown(screen.getByRole("menuitemradio", { name: "In cottura" }), { key: "Escape" });
  expect(screen.queryByRole("menu")).toBeNull();

  const trigger = screen.getByRole("button", { name: "Preparazione di Mozzarella di bufala D.O.P." });
  expect(trigger).toContainElement(screen.getByText("Mozzarella di bufala D.O.P."));
  fireEvent.click(trigger.querySelector("svg")!);
  expect(screen.getByRole("menu")).toBeVisible();
  fireEvent.keyDown(screen.getByRole("menuitemradio", { name: "In cottura" }), { key: "Escape" });
  fireEvent.click(screen.getByRole("button", { name: "Rimuovi mozzarella" }));
  expect(remove).toHaveBeenCalledOnce();
  expect(change).not.toHaveBeenCalled();
  expect(screen.queryByRole("menu")).toBeNull();
});
