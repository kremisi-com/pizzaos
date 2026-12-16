import { cleanupDom, domFireEvent as fireEvent, domScreen as screen, domWaitFor as waitFor, renderDom as render } from "@pizzaos/testing";
import type { PlatformIntegrations, PlatformIntegrationsApi } from "@pizzaos/domain";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PlatformIntegrationsScreen } from "../features/platform-integrations";

const snapshot: PlatformIntegrations = {
  environment: "test",
  integrations: [{ id: "marketing_email", label: "Email marketing", ready: true, requirements: [], settings: {
    mode: "disabled", testRecipients: [], monthlyBudgetCents: 0, messageCostCents: 0, maxDailyAttempts: 0,
  } }],
};

function fixture() {
  const api = {
    get: vi.fn<PlatformIntegrationsApi["get"]>().mockResolvedValue(snapshot),
    save: vi.fn<PlatformIntegrationsApi["save"]>().mockResolvedValue(snapshot),
  };
  return api;
}

async function open(api: PlatformIntegrationsApi) {
  render(<PlatformIntegrationsScreen api={api} />);
  await waitFor(() => expect(screen.getByRole("combobox")).toBeTruthy());
}

function recipientsInput() {
  const element = document.querySelector<HTMLInputElement | HTMLTextAreaElement>('textarea, input[type="text"]');
  if (!element) throw new Error("Il form deve offrire un campo per i destinatari di test");
  return element;
}

afterEach(cleanupDom);

describe("platform integrations administration public UI", () => {
  it.each(["test", "production"] as const)("keeps drafts and saves only the selected store in %s", async environment => {
    const api = fixture();
    const integrations = ["a", "b"].map(id => ({
      ...snapshot.integrations[0], id: "sms_" + id, store: { id, name: "Sede " + id },
      phoneProvider: "twilio_sms" as const, label: "Twilio SMS"
    }));
    api.get.mockResolvedValue({ environment, integrations: [...snapshot.integrations, ...integrations] });
    render(<PlatformIntegrationsScreen api={api} />);
    const picker = await screen.findByRole("combobox", { name: "Pizzeria" });
    const select = (value: string) => fireEvent.change(picker, { target: { value } });
    const mode = () => screen.getByRole("combobox", { name: "Modalità" }) as HTMLSelectElement;
    select("a");
    expect(screen.getByRole("option", { name: "Produzione" })).toHaveProperty("disabled", environment === "test");
    expect(screen.getByRole("option", { name: "Sandbox" })).toHaveProperty("disabled", false);
    fireEvent.change(mode(), { target: { value: "testing" } });
    select("b");
    expect(mode().value).toBe("disabled");
    select("a");
    expect(mode().value).toBe("testing");
    api.save.mockResolvedValue({ environment, integrations: integrations.map(item => item.id === "sms_a"
      ? { ...item, settings: { ...item.settings, mode: "testing" } } : item) });
    fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    select("b");
    await waitFor(() => expect(api.save).toHaveBeenCalledWith("sms_a", { mode: { expected: "disabled", value: "testing" } }));
    expect(mode().value).toBe("disabled");
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("loads environment and requires explicit saving of changed fields only", async () => {
    const api = fixture();
    await open(api);
    expect(document.body.textContent).toContain("test");
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "testing" } });
    expect(api.save).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /^Salva$/i }));
    await waitFor(() => expect(api.save).toHaveBeenCalledWith("marketing_email", { mode: { expected: "disabled", value: "testing" } }));
  });

  it("retains the draft after failure and reconciles a committed lost response with GET", async () => {
    const api = fixture();
    api.save.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await open(api);
    fireEvent.change(recipientsInput(), { target: { value: "allowed@example.test" } });
    fireEvent.click(screen.getByRole("button", { name: /^Salva$/i }));
    await waitFor(() => expect(screen.getByRole("button", { name: /^Riprova$/i })).toBeTruthy());
    expect(recipientsInput().value).toBe("allowed@example.test");
    expect(api.save).toHaveBeenCalledTimes(1);
    api.get.mockResolvedValue({ ...snapshot, integrations: snapshot.integrations.map(item => ({ ...item, settings: { ...item.settings, testRecipients: ["allowed@example.test"] } })) });
    fireEvent.click(screen.getByRole("button", { name: /^Riprova$/i }));
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
    expect(api.save).toHaveBeenCalledTimes(1);
    expect(recipientsInput().value).toBe("allowed@example.test");
  });

  it("preserves local fields and their original preconditions when recovery discovers a competing write", async () => {
    const api = fixture();
    api.save.mockRejectedValue(new Error("Conflitto"));
    await open(api);
    fireEvent.change(recipientsInput(), { target: { value: "local@example.test" } });
    fireEvent.click(screen.getByRole("button", { name: /^Salva$/i }));
    await waitFor(() => expect(screen.getByRole("button", { name: /^Riprova$/i })).toBeTruthy());
    api.get.mockResolvedValue({ ...snapshot, integrations: snapshot.integrations.map(item => ({ ...item, settings: { ...item.settings, testRecipients: ["remote@example.test"] } })) });
    fireEvent.click(screen.getByRole("button", { name: /^Riprova$/i }));
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
    expect(recipientsInput().value).toBe("local@example.test");
    for (const [, patch] of api.save.mock.calls) expect(patch.testRecipients).toEqual({ expected: [], value: ["local@example.test"] });
    expect(screen.getByRole("button", { name: /^Usa configurazione salvata$/i })).toBeTruthy();
  });

  it("checks preparation without implicitly activating integrations", async () => {
    const api = fixture();
    await open(api);
    fireEvent.click(screen.getByRole("button", { name: /^Passaggio a operativo$/i }));
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
    expect(api.save).not.toHaveBeenCalled();
  });
});
