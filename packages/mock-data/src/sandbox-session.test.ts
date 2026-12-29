import { expect, it } from "vitest";
import { browserDemoStorage, loadDemoState } from "./index";

class StorageDouble {
  readonly rows = new Map<string, string>();
  get length() { return this.rows.size; }
  key(index: number) { return [...this.rows.keys()][index] ?? null; }
  getItem(key: string) { return this.rows.get(key) ?? null; }
  setItem(key: string, value: string) { this.rows.set(key, value); }
  removeItem(key: string) { this.rows.delete(key); }
}

it.each(["admin", "client"] as const)("isola ogni nuovo ingresso %s anche nella stessa scheda", surface => {
  const browser = {
    location: { origin: "https://" + surface + ".sandbox.pizzaos.app" },
    document: { body: { dataset: { sandboxDemo: "a".repeat(64) } } },
    sessionStorage: new StorageDouble(),
    get localStorage(): StorageDouble { throw new Error("Lo storage permanente è vietato"); }
  };
  browser.sessionStorage.setItem("other", "unrelated");
  const first = browserDemoStorage(browser)!;
  loadDemoState(surface, { storage: first });
  const keys = ["pizzaos:poc:state:" + surface, "pizzaos:client:cart-state:v1", "pizzaos-selected-base", "pizzaos-admin-profile-demo"];
  for (const key of keys) first.setItem(key, "contatto e ordini del primo ingresso");
  for (const key of keys) expect(browserDemoStorage(browser)?.getItem(key)).toBe("contatto e ordini del primo ingresso");
  browser.document.body.dataset.sandboxDemo = "b".repeat(64);
  const second = browserDemoStorage(browser)!;
  for (const key of keys) {
    expect(second.getItem(key)).toBeNull();
    second.setItem(key, "nuovo");
    first.setItem(key, "scrittura tardiva");
    first.removeItem(key);
    expect(second.getItem(key)).toBe("nuovo");
    expect(first.getItem(key)).toBeNull();
  }
  expect([...browser.sessionStorage.rows.values()].join(" ")).not.toContain("primo ingresso");
  expect(browser.sessionStorage.getItem("other")).toBe("unrelated");
  browser.document.body.dataset.sandboxDemo = "";
  expect(browserDemoStorage(browser)).toBeUndefined();
});

it("conserva la persistenza locale del pilota", () => {
  const browser = {
    location: { origin: "https://admin.pilot.pizzaos.app" },
    document: { body: null },
    localStorage: new StorageDouble(), sessionStorage: new StorageDouble(),
  };
  expect(browserDemoStorage(browser)).toBe(browser.localStorage);
});
