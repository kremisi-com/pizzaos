// @vitest-environment node
import { EventEmitter } from "node:events";
import { createECDH } from "node:crypto";
import * as webPush from "web-push";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createWebPushSender, readOrderPushConfiguration } from "./order-push/sender";

const transport = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("node:https", () => ({ request: (...args: unknown[]) => transport.request(...args) }));
const vapid = webPush.generateVAPIDKeys();
const configuration = { ...vapid, subject: "mailto:push@pizzaos.test" };
const ec = createECDH("prime256v1");
const subscription = { endpoint: "https://fcm.googleapis.com/fcm/send/sender-test", keys: { p256dh: ec.generateKeys().toString("base64url"), auth: Buffer.alloc(16, 8).toString("base64url") } };
const payload = { title: "Ordine accettato", body: "Apri PizzaOS", orderId: "ordine", tag: "event-1" };
afterEach(() => { vi.useRealTimers(); transport.request.mockReset(); });

function response(statusCode: number, headers: Record<string, string> = {}) {
  return Object.assign(new EventEmitter(), { statusCode, headers, resume() {} });
}
function outgoing() {
  const stream = new EventEmitter();
  return Object.assign(stream, { end: vi.fn<(body?: Buffer | null) => void>(), destroy(error: Error) { stream.emit("error", error); return stream; } });
}
describe("Web Push provider adapter", () => {
  it("requires explicit enablement and validates configured VAPID keys locally", () => {
    expect(readOrderPushConfiguration({})).toBeNull();
    expect(() => readOrderPushConfiguration({ ORDER_PUSH_ENABLED: "true" })).toThrow();
    expect(() => readOrderPushConfiguration({ ORDER_PUSH_ENABLED: "true", ORDER_PUSH_VAPID_PUBLIC_KEY: webPush.generateVAPIDKeys().publicKey, ORDER_PUSH_VAPID_PRIVATE_KEY: vapid.privateKey, ORDER_PUSH_VAPID_SUBJECT: configuration.subject })).toThrow();
    expect(readOrderPushConfiguration({ ORDER_PUSH_ENABLED: "true", ORDER_PUSH_VAPID_PUBLIC_KEY: vapid.publicKey, ORDER_PUSH_VAPID_PRIVATE_KEY: vapid.privateKey, ORDER_PUSH_VAPID_SUBJECT: configuration.subject })).toEqual(configuration);
  });
  it("encrypts before sending and treats redirects as errors without following them", async () => {
    let reply: ReturnType<typeof response> | undefined;
    const request = outgoing();
    transport.request.mockImplementation((_url: unknown, _options: unknown, callback: (value: ReturnType<typeof response>) => void) => {
      request.end.mockImplementation(() => { reply = response(302); callback(reply); queueMicrotask(() => reply?.emit("end")); });
      return request;
    });
    await expect(createWebPushSender(configuration).send(subscription, payload)).rejects.toMatchObject({ statusCode: 302 });
    expect(transport.request).toHaveBeenCalledTimes(1);
    const encrypted: unknown = request.end.mock.calls[0]?.[0];
    expect(Buffer.isBuffer(encrypted)).toBe(true);
    expect(Buffer.isBuffer(encrypted) && encrypted.includes(Buffer.from(payload.title))).toBe(false);
  });
  it("propagates only retry classification metadata and succeeds on 201", async () => {
    let code = 429;
    transport.request.mockImplementation((_url: unknown, _options: unknown, callback: (value: ReturnType<typeof response>) => void) => {
      const request = outgoing(); request.end.mockImplementation(() => { const reply = response(code, { "retry-after": "30" }); callback(reply); queueMicrotask(() => reply.emit("end")); }); return request;
    });
    await expect(createWebPushSender(configuration).send(subscription, payload)).rejects.toMatchObject({ statusCode: 429, retryAfter: "30" });
    code = 201;
    await expect(createWebPushSender(configuration).send(subscription, payload)).resolves.toBeUndefined();
  });
  it("aborts at an absolute deadline even if response never ends", async () => {
    vi.useFakeTimers();
    transport.request.mockImplementation((_url: unknown, _options: unknown, callback: (value: ReturnType<typeof response>) => void) => {
      const request = outgoing(); request.end.mockImplementation(() => callback(response(201))); return request;
    });
    const result = expect(createWebPushSender(configuration).send(subscription, payload)).rejects.toThrow("scaduto");
    await vi.advanceTimersByTimeAsync(15_000); await result;
  });
});
