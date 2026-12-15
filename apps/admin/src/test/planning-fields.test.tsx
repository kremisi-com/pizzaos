import { afterEach, expect, it, vi } from "vitest";
import { cleanupDom, domFireEvent, domScreen, domWaitFor, renderDom } from "@pizzaos/testing";
import { defaultDeliveryPlanning, emptyPlanningDay, type OperationalSetup } from "@pizzaos/domain";
import { OperationalRules } from "../features/orders";

afterEach(cleanupDom);

it("prepara una serata separata dalla settimana e invia solo le regole cambiate", async () => {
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
  const save = vi.fn(async () => null);
  renderDom(<OperationalRules setup={setup} busy={false} canWrite boardHref="/" onSave={save} />);
  const change = (name: string, value: string) =>
    domFireEvent.change(domScreen.getByLabelText(name), { target: { value } });
  domFireEvent.click(domScreen.getByLabelText("Pianificazione di cucina e consegne"));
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
