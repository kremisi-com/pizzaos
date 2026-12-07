import { afterEach, expect, it, vi } from "vitest";
import { cleanupDom, domFireEvent, domScreen, renderDom } from "@pizzaos/testing";
import type { IndividualDeliveryAddress } from "@pizzaos/domain";
import { act, useState } from "react";
import { DeliveryAddressField } from "../features/individual-ordering";

const address: IndividualDeliveryAddress = { text: "Via Verdi 10, Torino", latitude: 45.071, longitude: 7.681 };
const position = { latitude: 45.07, longitude: 7.68 };
const lookup = vi.fn<(storeId: string, coordinates: typeof position, signal?: AbortSignal) => Promise<IndividualDeliveryAddress | null>>();
const getPosition = vi.fn<Geolocation["getCurrentPosition"]>();

function fixture(initialAddress?: IndividualDeliveryAddress) {
  const updated = vi.fn();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("navigator", Object.create(navigator, { geolocation: { value: { getCurrentPosition: getPosition } } }));
  function Checkout({ storeId = "torino", disabled = false, notes = "" }: { storeId?: string; disabled?: boolean; notes?: string }) {
    const [address, setAddress] = useState(initialAddress);
    return <DeliveryAddressField storeId={storeId} address={address} disabled={disabled} search={undefined} locate={lookup}
      onChange={address => { setAddress(address); updated({ address, notes }); }} />;
  }
  const view = renderDom(<Checkout />);
  return {
    updated,
    button: domScreen.getByRole<HTMLButtonElement>("button", { name: "Usa La Mia Posizione" }),
    input: domScreen.getByRole<HTMLInputElement>("combobox", { name: "Indirizzo completo" }),
    status: domScreen.getByRole("status"),
    rerender: (props: Parameters<typeof Checkout>[0]) => view.rerender(<Checkout {...props} />),
    unmount: view.unmount,
  };
}

function receivedPosition() {
  const [success] = getPosition.mock.calls.at(-1)!;
  const coords = { ...position, accuracy: 10, altitude: null, altitudeAccuracy: null, heading: null, speed: null,
    toJSON: () => ({}) };
  return act(async () => { success({ coords, timestamp: Date.now(), toJSON: () => ({}) }); });
}

afterEach(() => { cleanupDom(); vi.resetAllMocks(); vi.unstubAllGlobals(); });

it("uses the position on click, fills an editable address and preserves later changes to other fields", async () => {
  lookup.mockResolvedValue(address);
  const f = fixture();
  expect(getPosition).not.toHaveBeenCalled();
  domFireEvent.click(f.button);
  expect(getPosition).toHaveBeenCalledOnce();
  expect(f.button.disabled).toBe(true);
  expect(f.input.disabled).toBe(false);
  f.rerender({ notes: "Citofono 4" });
  await receivedPosition();
  expect(lookup).toHaveBeenCalledWith("torino", position, expect.any(AbortSignal));
  expect(f.input.value).toBe(address.text);
  expect(f.updated).toHaveBeenCalledWith({ address, notes: "Citofono 4" });
  domFireEvent.change(f.input, { target: { value: "Via Verdi 12" } });
  expect(f.input.value).toBe("Via Verdi 12");
  expect(f.updated).toHaveBeenLastCalledWith({ address: undefined, notes: "Citofono 4" });
});

it("keeps the existing address after permission denial, an incomplete result or a network failure", async () => {
  const f = fixture(address);
  lookup.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error("Offline"));
  domFireEvent.click(f.button);
  const [, denied] = getPosition.mock.calls[0]!;
  act(() => denied?.({ code: 1, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3, message: "Denied" }));
  expect(f.status.textContent).toMatch(/permesso/i);
  expect(lookup).not.toHaveBeenCalled();
  for (const message of [/nessun indirizzo completo/i, /posizione.*non disponibile/i]) {
    expect(f.button.disabled).toBe(false);
    domFireEvent.click(f.button);
    await receivedPosition();
    expect(f.status.textContent).toMatch(message);
    expect(f.input.value).toBe(address.text);
  }
  expect(f.updated).not.toHaveBeenCalled();
});

it("ignores a lookup result after a manual edit, even if the request completes", async () => {
  let resolve!: (value: IndividualDeliveryAddress) => void;
  lookup.mockReturnValue(new Promise(done => { resolve = done; }));
  const f = fixture();
  domFireEvent.click(f.button);
  await receivedPosition();
  domFireEvent.change(f.input, { target: { value: "Via Rossi 1" } });
  expect(lookup.mock.calls[0]?.[2]?.aborted).toBe(true);
  await act(async () => { resolve(address); });
  expect(f.input.value).toBe("Via Rossi 1");
  expect(f.updated).not.toHaveBeenCalled();
});

it.each(["sede", "blocco", "uscita"])("ignores coordinates arriving after a change of %s", async changed => {
  const f = fixture();
  domFireEvent.click(f.button);
  if (changed === "sede") f.rerender({ storeId: "roma" });
  if (changed === "blocco") f.rerender({ disabled: true });
  if (changed === "uscita") f.unmount();
  await receivedPosition();
  expect(lookup).not.toHaveBeenCalled();
  expect(f.updated).not.toHaveBeenCalled();
});
