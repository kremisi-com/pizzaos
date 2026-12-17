import { afterEach, expect, it, vi } from "vitest";
import { cleanupDom, domFireEvent, domScreen, domWaitFor, renderDom } from "@pizzaos/testing";
import { defaultDeliveryPlanning, emptyPlanningDay, type OperationalSetup } from "@pizzaos/domain";
import { OperationalRules } from "../features/orders";

afterEach(cleanupDom);

const setup: OperationalSetup = {
  settings: {
    planning: defaultDeliveryPlanning(),
    week: Array.from({ length: 7 }, emptyPlanningDay),
    exceptions: {},
    departments: [{ id: "oven", name: "Forno", capacityGroup: "oven", minutes: 5, batchSize: 6 }],
    defaultDepartmentId: "oven",
    products: {},
    categories: {},
    precedence: ["delivery", "pickup"],
    riders: [{ riderId: "r", vehicle: "bike" }],
    fallbackSpeedKmH: 15
  },
  products: [],
  categories: [],
  riders: [{ id: "r", name: "Rider A" }]
};

it("prepara una serata separata dalla settimana e invia solo le regole cambiate", async () => {
  const save = vi.fn(async () => null);
  renderDom(<OperationalRules setup={setup} busy={false} canWrite boardHref="/" onSave={save} />);
  const change = (name: string, value: string) =>
    domFireEvent.change(domScreen.getByLabelText(name), { target: { value } });
  domFireEvent.click(domScreen.getByLabelText("Pianificazione di cucina e consegne"));
  domFireEvent.click(domScreen.getByRole("button", { name: "Turni" }));
  change("Solo per la data", "2030-01-02");
  change("Pizzaioli", "3");
  domFireEvent.click(domScreen.getByText("Aggiungi turno"));
  change("Rider", "r");
  change("Inizio turno", "19:30");
  domFireEvent.click(domScreen.getByText("Salva regole"));
  await domWaitFor(() =>
    expect(save).toHaveBeenCalledWith({
      planning: { expected: defaultDeliveryPlanning(), value: { ...defaultDeliveryPlanning(), enabled: true } },
      exceptions: {
        expected: {},
        value: {
          "2030-01-02": { ...emptyPlanningDay(), cooks: 3, shifts: [{ riderId: "r", from: 1170, until: 1320 }] }
        }
      }
    })
  );
  expect(domScreen.getByLabelText<HTMLInputElement>("Pizzaioli").value).toBe("3");
});

it("conserva le altre modifiche se il reparto aperto scompare durante la lettura", async () => {
  const save = vi.fn(async () => null);
  const view = (value: OperationalSetup) => <OperationalRules setup={value} busy={false} canWrite boardHref="/" onSave={save} />;
  const { rerender } = renderDom(view(setup));
  domFireEvent.click(domScreen.getByLabelText("Pianificazione di cucina e consegne"));
  const methods = Object.getOwnPropertyDescriptors(HTMLDialogElement.prototype);
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: { configurable: true, value(this: HTMLDialogElement) { this.open = true; } },
    close: { configurable: true, value(this: HTMLDialogElement) { this.open = false; } }
  });
  try {
    domFireEvent.click(domScreen.getByRole("button", { name: "Modifica Forno" }));
    expect(domScreen.getByRole("dialog")).toBeTruthy();
    rerender(view({ ...setup, settings: { ...setup.settings, departments: [], defaultDepartmentId: null } }));
    expect(domScreen.queryByRole("dialog")).toBeNull();
    domFireEvent.click(domScreen.getByText("Salva regole"));
    await domWaitFor(() => expect(save).toHaveBeenCalledWith({
      planning: { expected: defaultDeliveryPlanning(), value: { ...defaultDeliveryPlanning(), enabled: true } }
    }));
  } finally {
    for (const name of ["showModal", "close"]) {
      if (methods[name]) Object.defineProperty(HTMLDialogElement.prototype, name, methods[name]);
      else Reflect.deleteProperty(HTMLDialogElement.prototype, name);
    }
  }
});
