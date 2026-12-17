import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { expect, it } from "vitest";
import { DoseField } from "../features/dose-field";

it("inserisce grammi, mantiene kg in ricetta e segnala conversioni con perdita", () => {
  function Example() {
    const [dose, change] = useState<number | null>(0.2);
    return <><DoseField label="Pomodoro" value={dose} unit="kg" onChange={change} /><output>{dose}</output></>;
  }
  render(<Example />);
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "g" } });
  const input = screen.getByLabelText("Pomodoro");
  expect(input).toHaveValue(200);
  fireEvent.change(input, { target: { value: "100" } });
  expect(screen.getByRole("status")).toHaveTextContent("0.1");
  fireEvent.change(input, { target: { value: "0.5" } });
  expect(input).toBeInvalid();
  expect(screen.getByRole("status")).toHaveTextContent("0.1");
});
