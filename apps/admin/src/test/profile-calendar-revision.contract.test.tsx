import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StoreConfiguration } from "../features/individual-ordering";

type Props = Parameters<typeof StoreConfiguration>[0];
type Store = Props["store"];
type Save = NonNullable<Props["onSave"]>;

afterEach(cleanup);

function store(): Store {
  return {
    id: "roma", name: "Roma", latitude: 41.9, longitude: 12.5,
    acceptingOrders: true, ingredients: [], products: [], slots: [], deliveryBands: [],
    configurationRevision: "config-5",
    orderSchedule: {
      revision: 5,
      services:{week:Array.from({length:7},()=>({kitchen:[{from:600,until:720}],pickup:[{from:660,until:720}],delivery:[]})),exceptions:{},interval:15,deliveryLead:0,reserve:0,age:30,ovens:[{id:"oven",size:5,cycle:5}]},
      days: Array.from({ length: 7 }, (_, index) => ({ weekday: index + 1, windows: [{ startMinute: 660, endMinute: 720, capacity: 5 }] })),
    },
  };
}

function canonical(draft: Store, revision: number): Store {
  if (!draft.orderSchedule) throw new Error("Missing calendar in the public fixture");
  return { ...structuredClone(draft), configurationRevision: `config-${revision}`, orderSchedule: { ...structuredClone(draft.orderSchedule), revision } };
}

function renderProfile(onSave: Save) {
  const onSearchAddress = vi.fn<NonNullable<Props["onSearchAddress"]>>();
  return render(<StoreConfiguration store={store()} isNew={false} section="profile" busy={false} onSave={onSave} onSearchAddress={onSearchAddress} />);
}

function capacity() {
  const control = screen.getByRole("spinbutton", { name: "Pizze per infornata" });
  if (!(control instanceof HTMLInputElement)) throw new Error("Calendar capacity must be an input");
  return control;
}

function changeCapacity(value: number, blur = true) {
  const input = capacity();
  fireEvent.change(input, { target: { value: String(value) } });
  if (blur) fireEvent.blur(input);
}

describe("profile calendar autosave revision public contract", () => {
  it("saves an edit queued during the first request using the canonical revision without losing the edit", async () => {
    let resolveFirst: ((value: Store) => void) | undefined;
    let firstDraft: Store | undefined;
    const pending = new Promise<Store>((resolve) => { resolveFirst = resolve; });
    const onSave = vi.fn<Save>().mockImplementationOnce((draft) => {
      firstDraft = structuredClone(draft);
      return pending;
    }).mockImplementation(async (draft) => canonical(draft, 7));
    renderProfile(onSave);
    changeCapacity(6);
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    changeCapacity(7);
    await act(async () => {
      if (!firstDraft) throw new Error("The first save did not receive the calendar");
      resolveFirst?.(canonical(firstDraft, 6));
    });
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(2));
    const second = onSave.mock.calls[1];
    expect(second?.[0]).toMatchObject({ configurationRevision: "config-6", orderSchedule: { revision: 6 } });
    expect(second?.[1]).toMatchObject({ configurationRevision: "config-6", orderSchedule: { revision: 6 } });
    expect(second?.[0].orderSchedule?.services?.ovens[0]?.size).toBe(7);
    expect(capacity().value).toBe("7");
    expect(screen.queryByRole("button", { name: "Riprova salvataggio" })).toBeNull();
  });

  it("preserves a capacity edit followed by applying the day to the whole week while the canonical response arrives", async () => {
    let resolveFirst: ((value: Store) => void) | undefined;
    let firstDraft: Store | undefined;
    let persisted: Store | undefined;
    let revision = 5;
    const rejected: Store[] = [];
    const pending = new Promise<Store>((resolve) => { resolveFirst = resolve; });
    const onSave = vi.fn<Save>().mockImplementationOnce((draft) => {
      firstDraft = structuredClone(draft);
      return pending;
    }).mockImplementation(async (draft, original) => {
      if (original.configurationRevision !== `config-${revision}` || draft.orderSchedule?.revision !== revision) {
        rejected.push(structuredClone(draft));
        return false;
      }
      revision += 1;
      persisted = canonical(draft, revision);
      return persisted;
    });
    renderProfile(onSave);
    changeCapacity(6);
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    changeCapacity(7, false);
    await act(async () => {
      if (!firstDraft) throw new Error("The first save did not receive the calendar");
      revision = 6;
      resolveFirst?.(canonical(firstDraft, revision));
      await Promise.resolve();
      fireEvent.blur(capacity());
      const copy = screen.getAllByRole("button", { name: "Applica a tutta la settimana" })[0];
      if (!copy) throw new Error("The public copy-day action is missing");
      fireEvent.click(copy);
    });
    await waitFor(() => expect(onSave.mock.calls.length).toBeGreaterThanOrEqual(2));
    expect(onSave.mock.calls[1]?.[0].orderSchedule?.revision).toBe(6);
    expect(onSave.mock.calls[1]?.[1].configurationRevision).toBe("config-6");
    await waitFor(() => expect(persisted?.orderSchedule?.services?.ovens[0]?.size).toBe(7));
    expect(persisted?.orderSchedule?.services?.week.every(day=>day.pickup[0]?.from===660)).toBe(true);
    expect(rejected).toEqual([]);
    expect(screen.queryByRole("button", { name: "Riprova salvataggio" })).toBeNull();
  });

  it("keeps the draft and failure state for a real remote conflict without retrying automatically", async () => {
    const onSave = vi.fn<Save>().mockResolvedValue(false);
    renderProfile(onSave);
    changeCapacity(8);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Riprova salvataggio" })).not.toBeNull());
    expect(capacity().value).toBe("8");
    expect(onSave).toHaveBeenCalledTimes(1);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 100)); });
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(capacity().value).toBe("8");
  });
});
