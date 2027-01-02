import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OrderPushApi } from "@pizzaos/domain";
import { cleanupDom, renderDom, domScreen as screen, domFireEvent as fireEvent, domWaitFor as waitFor } from "@pizzaos/testing";
import { OrderPushPrompt } from "../features/order-push";
import { createOrderPushApi } from "../composition/api/order-push-api";

const invitation = "Attiva le notifiche per restare aggiornato in tempo reale sul tuo ordine";
const data = { endpoint: "https://fcm.googleapis.com/fcm/send/test", keys: { p256dh: "browser-public-key", auth: "browser-auth-key" } };
const browserSubscription = { endpoint: data.endpoint, toJSON: () => data, unsubscribe: vi.fn().mockResolvedValue(true) };
const publicKey = "BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

function api() {
  return { configuration: vi.fn().mockResolvedValue({ enabled: true, publicKey, subscribed: false }),
    subscribe: vi.fn().mockResolvedValue(undefined), unsubscribe: vi.fn().mockResolvedValue(undefined) } satisfies OrderPushApi;
}

function browser(options: { permission?: NotificationPermission; result?: NotificationPermission; ios?: boolean; standalone?: boolean; existing?: boolean } = {}) {
  vi.stubGlobal("isSecureContext", true);
  let permission: NotificationPermission = options.permission ?? "default";
  const requestPermission = vi.fn(() => { permission = options.result ?? "granted"; return Promise.resolve(permission); });
  vi.stubGlobal("Notification", { get permission() { return permission; }, requestPermission });
  vi.stubGlobal("PushManager", class PushManager {});
  const getSubscription = vi.fn().mockResolvedValue(options.existing ? browserSubscription : null);
  const subscribe = vi.fn().mockResolvedValue(browserSubscription);
  const registration = { pushManager: { getSubscription, subscribe }, active: { state: "activated" } };
  vi.stubGlobal("navigator", { userAgent: options.ios ? "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1" : "Mozilla/5.0 Chrome/130.0",
    platform: options.ios ? "iPhone" : "Linux", maxTouchPoints: options.ios ? 5 : 0,
    standalone: options.standalone ?? false,
    serviceWorker: { register: vi.fn().mockResolvedValue(registration), ready: Promise.resolve(registration),
      getRegistration: vi.fn().mockResolvedValue(registration) } });
  vi.stubGlobal("matchMedia", vi.fn((query: string) => ({ matches: query.includes("standalone") && !!options.standalone,
    media: query, onchange: null, addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn() })));
  return { requestPermission, getSubscription, subscribe };
}

const props = { accountId: "buyer", storeId: "store", orderId: "order" };
let scenario = 0;
beforeEach(() => { localStorage.clear(); sessionStorage.clear(); props.orderId = `order-${++scenario}`; });
afterEach(() => { vi.unstubAllEnvs(); cleanupDom(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("invito notifiche ordine", () => {
  it("non espone l’endpoint precedente e lo rinnova solo dopo il consenso esplicito", async () => {
    vi.stubEnv("NEXT_PUBLIC_PIZZAOS_PRODUCTION", "1");
    const native = browser({ permission: "granted", existing: true });
    const service = api();
    const previous = { ...browserSubscription, endpoint: "https://example.test/old", unsubscribe: vi.fn().mockResolvedValue(true),
      options: { applicationServerKey: new Uint8Array(65).buffer } };
    native.getSubscription.mockResolvedValue(previous);
    const key = Uint8Array.from(atob(publicKey), c => c.charCodeAt(0));
    native.subscribe.mockResolvedValue({ ...browserSubscription, options: { applicationServerKey: key.buffer } });
    renderDom(<OrderPushPrompt {...props} api={service} />);
    const button = await screen.findByRole("button", { name: "Ok" });
    expect(service.configuration).toHaveBeenCalledWith(props.storeId);
    expect(previous.unsubscribe).not.toHaveBeenCalled();
    fireEvent.click(button);
    await waitFor(() => expect(service.subscribe).toHaveBeenCalledWith(props.storeId, data));
    expect(previous.unsubscribe).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(service.configuration.mock.calls)).not.toContain(previous.endpoint);
  });

  it("richiede il permesso direttamente dal clic e conferma solo dopo la registrazione server", async () => {
    const native = browser();
    const service = api();
    let complete: () => void = () => undefined;
    service.subscribe.mockImplementationOnce(() => new Promise<void>(resolve => { complete = resolve; }));
    const previousOverflow = document.body.style.overflow;
    renderDom(<OrderPushPrompt {...props} api={service} />);
    expect(await screen.findByText(invitation)).toBeTruthy();
    // Text exists while the native dialog is still closed; wait for showModal's
    // accessible result before asserting modal focus and page scroll locking.
    const prompt = await screen.findByRole("dialog", { name: "Notifiche ordine" });
    expect(prompt.getAttribute("aria-modal")).toBe("true");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Ok" }));
    expect(document.body.style.overflow).toBe("hidden");
    expect(native.requestPermission).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Ok" }));
    expect(native.requestPermission).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(service.subscribe).toHaveBeenCalledWith(props.storeId, data));
    expect(document.body.textContent).not.toMatch(/notifiche attivate/i);
    complete();
    // React can remove the dialog before the effect cleanup restores page scrolling.
    await waitFor(() => {
      expect(screen.queryByText(invitation)).toBeNull();
      expect(document.body.style.overflow).toBe(previousOverflow);
    });
    expect(JSON.stringify(localStorage)).not.toContain(data.endpoint);
    for (let index = 0; index < localStorage.length; index++) {
      const value = localStorage.getItem(localStorage.key(index)!);
      expect(value).not.toContain(data.endpoint);
      expect(value).not.toContain(data.keys.auth);
    }
  });

  it("ricorda Non ora per account e ordine al rimontaggio e ripropone per un ordine nuovo", async () => {
    browser(); const service = api();
    const first = renderDom(<OrderPushPrompt {...props} api={service} />);
    fireEvent.click(await screen.findByRole("button", { name: "Non ora" }));
    first.unmount();
    const remounted = renderDom(<OrderPushPrompt {...props} api={service} />);
    await waitFor(() => expect(service.configuration).toHaveBeenCalled());
    expect(screen.queryByText(invitation)).toBeNull();
    remounted.rerender(<OrderPushPrompt {...props} orderId="new-order" api={service} />);
    expect(await screen.findByText(invitation)).toBeTruthy();
  });

  it("non eredita Non ora da un altro account", async () => {
    browser(); const service = api();
    const mounted = renderDom(<OrderPushPrompt {...props} api={service} />);
    fireEvent.click(await screen.findByRole("button", { name: "Non ora" }));
    mounted.rerender(<OrderPushPrompt {...props} accountId="other-buyer" api={service} />);
    expect(await screen.findByText(invitation)).toBeTruthy();
  });

  it("con denied non mostra un nuovo invito e non richiede il permesso", async () => {
    const native = browser({ permission: "denied" }); const service = api();
    renderDom(<OrderPushPrompt {...props} api={service} />);
    await Promise.resolve();
    expect(screen.queryByText(invitation)).toBeNull();
    expect(native.requestPermission).not.toHaveBeenCalled();
    expect(service.subscribe).not.toHaveBeenCalled();
  });

  it("con granted e iscrizione corrente non ripropone l'invito", async () => {
    const native = browser({ permission: "granted", existing: true }); const service = api();
    service.configuration.mockResolvedValue({ enabled: true, publicKey, subscribed: true });
    renderDom(<OrderPushPrompt {...props} api={service} />);
    await waitFor(() => expect(service.configuration).toHaveBeenCalled());
    expect(screen.queryByText(invitation)).toBeNull();
    expect(native.requestPermission).not.toHaveBeenCalled();
  });

  it("al cambio account rilegge il consenso applicativo anche con permesso browser granted", async () => {
    const native = browser({ permission: "granted", existing: true }); const service = api();
    service.configuration.mockResolvedValue({ enabled: true, publicKey, subscribed: true });
    const mounted = renderDom(<OrderPushPrompt {...props} api={service} />);
    await waitFor(() => expect(service.configuration).toHaveBeenCalled());
    expect(screen.queryByText(invitation)).toBeNull();
    service.configuration.mockResolvedValue({ enabled: true, publicKey, subscribed: false });
    mounted.rerender(<OrderPushPrompt {...props} accountId="other-buyer" api={service} />);
    fireEvent.click(await screen.findByRole("button", { name: "Ok" }));
    await waitFor(() => expect(service.subscribe).toHaveBeenCalledWith(props.storeId, data));
    expect(native.requestPermission).not.toHaveBeenCalled();
  });

  it("permette il retry dopo errore server senza ripetere la richiesta nativa granted", async () => {
    const native = browser(); const service = api();
    service.subscribe.mockRejectedValueOnce(new Error("Registrazione temporaneamente non disponibile"));
    renderDom(<OrderPushPrompt {...props} api={service} />);
    fireEvent.click(await screen.findByRole("button", { name: "Ok" }));
    await waitFor(() => expect(service.subscribe).toHaveBeenCalledTimes(1));
    const retry = await screen.findByRole("button", { name: /riprova|ok/i });
    await waitFor(() => expect(retry).toHaveProperty("disabled", false));
    fireEvent.click(retry);
    await waitFor(() => expect(service.subscribe).toHaveBeenCalledTimes(2));
    expect(native.requestPermission).toHaveBeenCalledTimes(1);
  });

  it("il permesso chiuso resta ritentabile e non registra l'iscrizione", async () => {
    const native = browser({ result: "default" }); const service = api();
    renderDom(<OrderPushPrompt {...props} api={service} />);
    fireEvent.click(await screen.findByRole("button", { name: "Ok" }));
    await waitFor(() => expect(native.requestPermission).toHaveBeenCalledTimes(1));
    expect(service.subscribe).not.toHaveBeenCalled();
    const retry = await screen.findByRole("button", { name: /riprova|ok/i });
    await waitFor(() => expect(retry).toHaveProperty("disabled", false));
    fireEvent.click(retry);
    expect(native.requestPermission).toHaveBeenCalledTimes(2);
  });

  it("nasconde l'invito nei browser non supportati", async () => {
    browser(); vi.stubGlobal("PushManager", undefined); const service = api();
    renderDom(<OrderPushPrompt {...props} api={service} />);
    await Promise.resolve();
    expect(screen.queryByText(invitation)).toBeNull();
    expect(screen.queryByRole("button", { name: "Ok" })).toBeNull();
  });

  it("nasconde l'invito quando il servizio non è configurato", async () => {
    browser(); const service = api();
    service.configuration.mockResolvedValue({ enabled: false, publicKey: null, subscribed: false });
    renderDom(<OrderPushPrompt {...props} api={service} />);
    await waitFor(() => expect(service.configuration).toHaveBeenCalled());
    expect(screen.queryByText(invitation)).toBeNull();
  });

  it("su iOS browser presenta istruzioni Home senza aprire il permesso nativo", async () => {
    const native = browser({ ios: true }); const service = api();
    renderDom(<OrderPushPrompt {...props} api={service} />);
    expect(await screen.findByText(/aggiungi.*home/i)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Ok" })).toBeNull();
    expect(native.requestPermission).not.toHaveBeenCalled();
  });

  it("consente l'attivazione dalla pagina Ordini nell'app iOS installata", async () => {
    const native = browser({ ios: true, standalone: true }); const service = api();
    renderDom(<OrderPushPrompt {...props} api={service} recovery />);
    fireEvent.click(await screen.findByRole("button", { name: /ok|attiva.*notifiche/i }));
    expect(native.requestPermission).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(service.subscribe).toHaveBeenCalledWith(props.storeId, data));
  });

  it("recovery non ripropone automaticamente l'invito agli altri browser", async () => {
    browser(); const service = api();
    renderDom(<OrderPushPrompt {...props} api={service} recovery />);
    await Promise.resolve();
    expect(screen.queryByText(invitation)).toBeNull();
  });
});

describe("adapter HTTP push cliente", () => {
  it("riconosce il solo endpoint browser nella richiesta di configurazione", async () => {
    const value = { enabled: true, publicKey, subscribed: true };
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify(value)));
    vi.stubGlobal("fetch", fetcher);
    const service = createOrderPushApi();
    expect(await service.configuration("store", data.endpoint)).toEqual(value);
    const [input] = fetcher.mock.calls[0]!;
    const url = new URL(String(input), "https://pizzaos.test");
    expect(url.pathname).toBe("/api/pilot/v1/pilot/push");
    expect(url.searchParams.get("storeId")).toBe("store");
    expect(url.searchParams.get("endpoint")).toBe(data.endpoint);
    expect([...url.searchParams.keys()].sort()).toEqual(["endpoint", "storeId"]);
  });

  it("usa API same-origin senza inviare identità account o sessioni nel body", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetcher);
    const service = createOrderPushApi();
    await service.subscribe("store", data);
    const [url, options] = fetcher.mock.calls[0]!;
    expect(url).toBe("/api/pilot/v1/pilot/push/subscriptions");
    expect(options).toMatchObject({ method: "POST", body: JSON.stringify({ storeId: "store", subscription: data }) });
    await service.unsubscribe("store", data.endpoint);
    expect(fetcher).toHaveBeenLastCalledWith("/api/pilot/v1/pilot/push/unsubscribe", expect.objectContaining({ method: "POST", body: JSON.stringify({ storeId: "store", endpoint: data.endpoint }) }));
  });
});
