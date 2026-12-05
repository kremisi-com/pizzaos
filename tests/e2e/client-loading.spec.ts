import { expect, test, type Page, type Request } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";

const origin = process.env.PIZZAOS_E2E_CLIENT_URL ?? "http://127.0.0.1:4181";
const phase = process.env.PIZZAOS_LOADING_PHASE ?? "after";
const resourcePath = /\/api\/pilot\/v1\/pilot\/(session|stores(?:\/[^/?]+)?|groups\/context)(?:\?|$)/;
interface ReadEvent { phase: string; resource: string; key: string; startedMs: number; durationMs?: number; status?: number; outcome?: string }
interface Sample { reads?: ReadEvent[]; mode: "cold-menu" | "warm-cart" | "warm-menu"; ms: number; initialSyncMs?: number; requests: Record<string, number>; initialRender?: { ttfbMs: number | null; observedLcpMs: number | null; observedCls: number; observedLongTaskMs: number } }

async function initialRender(page: Page) {
  return page.evaluate(() => {
    const navigation = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    const observed = (window as typeof window & { __pizzaLoadingMetrics?: { lcpMs: number | null; cls: number; longTaskMs: number } }).__pizzaLoadingMetrics;
    return { ttfbMs: navigation ? navigation.responseStart - navigation.startTime : null,
      observedLcpMs: observed?.lcpMs ?? null, observedCls: observed?.cls ?? 0, observedLongTaskMs: observed?.longTaskMs ?? 0 };
  });
}

async function observe(page: Page) {
  await page.addInitScript(() => {
    const metrics = { lcpMs: null as number | null, cls: 0, longTaskMs: 0 };
    (window as typeof window & { __pizzaLoadingMetrics: typeof metrics }).__pizzaLoadingMetrics = metrics;
    for (const type of ["largest-contentful-paint", "layout-shift", "longtask"]) {
      if (!PerformanceObserver.supportedEntryTypes.includes(type)) continue;
      new PerformanceObserver(list => {
        for (const entry of list.getEntries()) {
          if (type === "largest-contentful-paint") metrics.lcpMs = entry.startTime;
          if (type === "longtask") metrics.longTaskMs += entry.duration;
          if (type === "layout-shift") {
            const shift = entry as PerformanceEntry & { hadRecentInput: boolean; value: number };
            if (!shift.hadRecentInput) metrics.cls += shift.value;
          }
        }
      }).observe({ type, buffered: true });
    }
  });
  let requests: Record<string, number> = {};
  let baselines = 0;
  let phase = "cold-menu";
  let reads: ReadEvent[] = [];
  const pending = new Map<Request, ReadEvent>();
  page.on("websocket", socket => socket.on("framereceived", frame => {
    if (String(frame.payload).includes('"type":"baseline_sync_end"')) baselines++;
  }));
  page.on("request", request => {
    const path = new URL(request.url()).pathname;
    if (request.method() === "GET" && resourcePath.test(path)) {
      requests[path] = (requests[path] ?? 0) + 1;
      const event: ReadEvent = { phase, resource: path.endsWith("/context") ? "context" : path.endsWith("/session") ? "session" : path.endsWith("/stores") ? "stores" : "catalog", key: path, startedMs: performance.now() };
      reads.push(event); pending.set(request, event);
    }
  });
  page.on("response", response => { const event = pending.get(response.request()); if (event) event.status = response.status(); });
  page.on("requestfinished", request => { const event = pending.get(request); if (event) { event.durationMs = performance.now() - event.startedMs; event.outcome = "completed"; pending.delete(request); } });
  page.on("requestfailed", request => { const event = pending.get(request); if (event) { event.durationMs = performance.now() - event.startedMs; event.outcome = "failed-or-cancelled"; pending.delete(request); } });
  // Controlled transport latency, identical before/after. It does not measure a cloud dependency.
  await page.route("**/api/pilot/v1/pilot/**", async route => {
    if (route.request().method() === "GET" && resourcePath.test(new URL(route.request().url()).pathname)) {
      await new Promise(resolve => setTimeout(resolve, 80));
    }
    await route.continue();
  });
  return { reset: (nextPhase: string) => { requests = {}; reads = []; phase = nextPhase; }, reads: () => reads.map(event => ({ ...event })), snapshot: () => ({ ...requests }), settleInitialUpdates: async () => {
    // Both shell and theme have an initial subscription in this fixture/layout.
    // Separate startup reconciliation from reuse without new invalidations.
    await expect.poll(() => baselines).toBeGreaterThanOrEqual(2);
    await page.waitForLoadState("networkidle");
  } };
}

test("misura ingresso e navigazioni calde con latenza controllata", async ({ browser }) => {
  const samples: Sample[] = [];
  for (let iteration = 0; iteration < 20; iteration++) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    const observation = await observe(page);
    let start = performance.now();
    await page.goto(`${origin}/ordina`);
    await expect(page.getByRole("heading", { name: "Pizza", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Aggiungi Pizza", exact: true })).toBeEnabled();
    const usableMs = performance.now() - start;
    const render = await initialRender(page);
    await observation.settleInitialUpdates();
    samples.push({ mode: "cold-menu", ms: usableMs, initialSyncMs: performance.now() - start, requests: observation.snapshot(), reads: observation.reads(), initialRender: render });
    observation.reset("warm-cart"); start = performance.now();
    await page.getByRole("button", { name: "Carrello", exact: true }).click();
    await expect(page.getByText("Carrello vuoto", { exact: true })).toBeVisible();
    const cartMs = performance.now() - start;
    await page.waitForLoadState("networkidle");
    samples.push({ mode: "warm-cart", ms: cartMs, requests: observation.snapshot(), reads: observation.reads() });
    observation.reset("warm-menu"); start = performance.now();
    await page.getByRole("button", { name: "Ordina", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Pizza", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Aggiungi Pizza", exact: true })).toBeEnabled();
    const menuMs = performance.now() - start;
    await page.waitForLoadState("networkidle");
    samples.push({ mode: "warm-menu", ms: menuMs, requests: observation.snapshot(), reads: observation.reads() });
    await context.close();
  }
  const summary = ["cold-menu", "warm-cart", "warm-menu"].map(mode => {
    const selected = samples.filter(sample => sample.mode === mode);
    const times = selected.map(sample => sample.ms).sort((a, b) => a - b);
    return { mode, count: selected.length, medianMs: (times[9] + times[10]) / 2, p95Ms: times[18],
      meanRequests: selected.reduce((sum, sample) => sum + Object.values(sample.requests).reduce((a, b) => a + b, 0), 0) / selected.length };
  });
  await mkdir(".codex/evidence", { recursive: true });
  await writeFile(`.codex/evidence/client-loading-${phase}.json`, JSON.stringify({
    sha: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
    nodeVersion: process.version,
    dirtyPaths: execFileSync("git", ["diff", "--name-only"], { encoding: "utf8" }).trim().split(/\r?\n/).filter(Boolean),
    untrackedSourcePaths: execFileSync("git", ["ls-files", "--others", "--exclude-standard", "--", "apps/client/src", "apps/client/app"], { encoding: "utf8" }).trim().split(/\r?\n/).filter(Boolean),
    evidence: "local production build, guest, fixture, 80ms controlled GET latency, mobile Chromium; cold ms ends at usable menu, cold request counts include initial realtime reconciliation; warm stages start after both initial baselines/networkidle; render observations stop at usable menu and are not final Core Web Vitals", summary, samples,
  }, null, 2));
  console.log(JSON.stringify({ phase, summary }));
  if (phase === "after") {
    for (const sample of samples.filter(item => item.mode !== "cold-menu")) {
      expect(sample.requests["/api/pilot/v1/pilot/stores/roma"] ?? 0).toBe(0);
      expect(sample.requests["/api/pilot/v1/pilot/stores"] ?? 0).toBe(0);
    }
  }
});

test("i link menu, carrello e checkout conservano documento e draft", async ({ page }) => {
  const pending = new Set<string>();
  let catalogCompleted = 0;
  page.on("request", request => { if (request.method() === "GET" && resourcePath.test(new URL(request.url()).pathname)) pending.add(request.url()); });
  page.on("requestfinished", request => {
    pending.delete(request.url());
    if (new URL(request.url()).pathname === "/api/pilot/v1/pilot/stores/roma") catalogCompleted++;
  });
  page.on("requestfailed", request => pending.delete(request.url()));
  await page.addInitScript(() => localStorage.setItem("pizzaos.individual-cart.v1", JSON.stringify({
    version: 1, updatedAt: new Date().toISOString(), cart: { storeId: "roma", mode: "pickup", slotId: null,
      notes: "", lines: [{ productId: "pizza", quantity: 2, optionIds: [], notes: "Ben cotta" }] },
  })));
  await page.goto(`${origin}/ordina`);
  await expect(page.getByRole("heading", { name: "Pizza", exact: true })).toBeVisible();
  // The fixture's initial realtime revision must be reconciled before testing warm reuse.
  await expect.poll(() => catalogCompleted).toBeGreaterThanOrEqual(2);
  await expect.poll(() => pending.size).toBe(0);
  const documentStart = await page.evaluate(() => performance.timeOrigin);
  const requests: string[] = [];
  page.on("request", request => { if (request.method() === "GET" && /\/pilot\/stores(?:\/roma)?$/.test(new URL(request.url()).pathname)) requests.push(request.url()); });
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.getByRole("link", { name: "Carrello · 2 articoli", exact: true }).click();
  await expect(page.getByLabel("Note per Pizza", { exact: true })).toHaveValue("Ben cotta");
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await page.getByTestId("cart-checkout-link").click();
  await expect(page.getByRole("heading", { name: "Consegna e pagamento", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "← Carrello", exact: true }).click();
  await expect(page.getByLabel("Note per Pizza", { exact: true })).toHaveValue("Ben cotta");
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(documentStart);
  expect(requests).toEqual([]);
});

test("un errore di riconciliazione conserva il carrello e consente retry del contesto", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("pizzaos.individual-cart.v1", JSON.stringify({
    version: 1, updatedAt: new Date().toISOString(), cart: { storeId: "roma", mode: "pickup", slotId: null,
      notes: "", lines: [{ productId: "pizza", quantity: 1, optionIds: [], notes: "Conserva questa nota" }] },
  })));
  await page.goto(`${origin}/ordina/carrello`);
  const notes = page.getByLabel("Note per Pizza", { exact: true });
  await expect(notes).toHaveValue("Conserva questa nota");
  const original = await notes.elementHandle();
  let unavailable = true;
  await page.route("**/api/pilot/v1/pilot/groups/context?**", async route => {
    if (unavailable) await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ code: "service_unavailable", message: "Contesto temporaneamente non disponibile." }) });
    else await route.continue();
  });
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  const alert = page.getByRole("alert").filter({ hasText: "Contesto temporaneamente non disponibile." });
  await expect(alert).toBeVisible();
  await expect(notes).toHaveValue("Conserva questa nota");
  expect(await original?.evaluate(element => element.isConnected)).toBe(true);
  await expect(page.locator("[inert]")).toBeVisible();
  unavailable = false;
  await alert.getByRole("button", { name: "Riprova", exact: true }).click();
  await expect(alert).toHaveCount(0);
  await expect(page.locator("[inert]")).toHaveCount(0);
  await expect(notes).toHaveValue("Conserva questa nota");
});

test("il solo focus riconcilia in background senza perdere un clic sul carrello valido", async ({ page }) => {
  const observation = await observe(page);
  await page.addInitScript(() => localStorage.setItem("pizzaos.individual-cart.v1", JSON.stringify({
    version: 1, updatedAt: new Date().toISOString(), cart: { storeId: "roma", mode: "pickup", slotId: null,
      notes: "", lines: [{ productId: "pizza", quantity: 1, optionIds: [], notes: "Nota conservata" }] },
  })));
  await page.goto(`${origin}/ordina/carrello`);
  const notes = page.getByLabel("Note per Pizza", { exact: true });
  await expect(notes).toHaveValue("Nota conservata");
  await observation.settleInitialUpdates();
  let release!: () => void;
  const blocked = new Promise<void>(resolve => { release = resolve; });
  let entered = false;
  await page.route("**/api/pilot/v1/pilot/groups/context?**", async route => {
    entered = true; await blocked; await route.continue().catch(() => {});
  });
  try {
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect.poll(() => entered).toBe(true);
    await expect(notes).toBeEnabled();
    await expect(page.locator("[inert]")).toHaveCount(0);
    await page.getByRole("button", { name: "Aumenta quantità Pizza", exact: true }).click();
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("pizzaos.individual-cart.v1") ?? "null").cart.lines[0].quantity)).toBe(2);
    release();
    await page.unrouteAll({ behavior: "wait" });
    await page.waitForLoadState("networkidle");
    await expect(notes).toHaveValue("Nota conservata");
  } finally { release(); }
});
