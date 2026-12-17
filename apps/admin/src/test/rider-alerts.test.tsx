import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { RiderLoad } from "@pizzaos/domain";
import { RiderAlerts } from "../features/rider-deliveries/rider-alerts";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("suona una volta per nuove assegnazioni live anche se il browser non consente il push", async () => {
  const start = vi.fn();
  const close = vi.fn();
  const gain = { gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() }, connect: vi.fn() };
  vi.stubGlobal("AudioContext", class {
    state = "running";
    currentTime = 0;
    resume = async () => undefined;
    close = close;
    createGain = () => gain;
    createOscillator = () => ({ frequency: { value: 0 }, connect: () => gain, start, stop: vi.fn() });
  });
  vi.stubGlobal("Notification", { requestPermission: async () => "denied" });
  const api = { configuration: vi.fn(), subscribe: vi.fn(), unsubscribe: vi.fn() };
  const load: RiderLoad = { storeId: "a", storeName: "Roma", riderId: "r", version: "v", availabilityVersion: null,
    unavailable: false, returningFrom: null, underway: false, orderIds: ["a"], wait: false };
  const view = render(<RiderAlerts api={api} loads={[load]} soundVersion={0} />);
  fireEvent.click(screen.getByRole("button", { name: "Attiva notifiche" }));
  await waitFor(() => expect(screen.getByRole("status")).toBeTruthy());
  view.rerender(<RiderAlerts api={api} loads={[{ ...load, orderIds: ["a", "b"] }]} soundVersion={0} />);
  expect(start).not.toHaveBeenCalled();
  const loads = [{ ...load, orderIds: ["a", "b", "c"] }];
  view.rerender(<RiderAlerts api={api} loads={loads} soundVersion={1} />);
  view.rerender(<RiderAlerts api={api} loads={loads} soundVersion={2} />);
  expect(start).toHaveBeenCalledOnce();
  expect(api.subscribe).not.toHaveBeenCalled();
  view.unmount();
  expect(close).toHaveBeenCalledOnce();
});
