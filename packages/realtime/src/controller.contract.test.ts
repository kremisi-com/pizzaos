import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createUpdatesController } from "./index";

type Options = Parameters<typeof createUpdatesController>[0];
type Access = Awaited<ReturnType<Options["authorize"]>>;

const epoch = Date.parse("2026-11-30T12:00:00.000Z");

function access(capability = "capability-a", expiresAt = epoch + 60_000): Access {
  return { url: "https://realtime.example.test", query: { capability, expiresAt, queryFingerprint: "scope-fingerprint-a" } };
}

function harness(authorize = vi.fn<Options["authorize"]>().mockResolvedValue(access())) {
  const renew = vi.fn();
  const close = vi.fn();
  const connect = vi.fn<Options["connect"]>(() => ({ renew, close }));
  const onChange = vi.fn<Options["onChange"]>();
  const onState = vi.fn<NonNullable<Options["onState"]>>();
  const controller = createUpdatesController({ authorize, connect, onChange, onState, now: () => Date.now() });
  return { controller, authorize, connect, renew, close, onChange, onState };
}

describe("updates controller public contract", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(epoch);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("authorizes and connects only once when start is repeated", async () => {
    const test = harness();
    test.controller.start();
    test.controller.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(test.authorize).toHaveBeenCalledTimes(1);
    expect(test.connect).toHaveBeenCalledTimes(1);
    expect(test.connect.mock.calls[0]?.[0]).toEqual(access());
    test.controller.stop();
  });

  it("renews ten seconds before expiry without invalidating data for the same scope fingerprint", async () => {
    const renewed = access("capability-b", epoch + 120_000);
    const authorize = vi.fn<Options["authorize"]>().mockResolvedValueOnce(access()).mockResolvedValue(renewed);
    const test = harness(authorize);
    test.controller.start();
    await vi.advanceTimersByTimeAsync(49_999);
    expect(authorize).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(authorize).toHaveBeenCalledTimes(2);
    expect(test.connect).toHaveBeenCalledTimes(1);
    expect(test.renew).toHaveBeenCalledWith(renewed.query);
    expect(test.onChange).not.toHaveBeenCalled();
    test.controller.stop();
  });

  it("has no periodic authorization or data work before renewal during quiet time", async () => {
    const authorize = vi.fn<Options["authorize"]>().mockResolvedValue(access("long-access", epoch + 600_000));
    const test = harness(authorize);
    test.controller.start();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(authorize).toHaveBeenCalledTimes(1);
    expect(test.connect).toHaveBeenCalledTimes(1);
    expect(test.onChange).not.toHaveBeenCalled();
    test.controller.stop();
  });

  it("refreshes authorization on demand", async () => {
    const test = harness();
    test.controller.start();
    await vi.advanceTimersByTimeAsync(0);
    test.controller.refresh();
    await vi.advanceTimersByTimeAsync(0);
    expect(test.authorize).toHaveBeenCalledTimes(2);
    test.controller.stop();
  });

  it("delivers live signal metadata to the consumer", async () => {
    const test = harness();
    test.controller.start();
    await vi.advanceTimersByTimeAsync(0);
    const signals = [{ scopeKind: "store", scopeId: "store-a", topic: "orders", revision: "revision-2" }] as const;
    const emit = test.connect.mock.calls[0]?.[1];
    expect(emit).toBeDefined();
    emit?.(signals);
    expect(test.onChange).toHaveBeenCalledWith(signals);
    test.controller.stop();
  });

  it("closes once and cancels all subsequent timers and refresh requests after stop", async () => {
    const test = harness();
    test.controller.start();
    await vi.advanceTimersByTimeAsync(0);
    test.controller.stop();
    test.controller.stop();
    test.controller.refresh();
    await vi.advanceTimersByTimeAsync(600_000);
    expect(test.close).toHaveBeenCalledTimes(1);
    expect(test.authorize).toHaveBeenCalledTimes(1);
    expect(test.renew).not.toHaveBeenCalled();
    expect(test.onState).toHaveBeenCalledWith("closed");
  });

  it("does not connect if pending authorization resolves after stop", async () => {
    let resolve: ((value: Access) => void) | undefined;
    const pending = new Promise<Access>((finish) => { resolve = finish; });
    const test = harness(vi.fn<Options["authorize"]>().mockReturnValue(pending));
    test.controller.start();
    test.controller.stop();
    resolve?.(access());
    await vi.advanceTimersByTimeAsync(120_000);
    expect(test.connect).not.toHaveBeenCalled();
    expect(test.onChange).not.toHaveBeenCalled();
  });

  it("ignores transport callbacks after stop", async () => {
    const test = harness();
    test.controller.start();
    await vi.advanceTimersByTimeAsync(0);
    const call = test.connect.mock.calls[0];
    expect(call).toBeDefined();
    test.controller.stop();
    test.onChange.mockClear();
    test.onState.mockClear();
    call?.[1]([{ scopeKind: "store", scopeId: "store-a", topic: "orders", revision: "late" }]);
    call?.[2]("live");
    expect(test.onChange).not.toHaveBeenCalled();
    expect(test.onState).not.toHaveBeenCalled();
  });

  it("does not persist subscription capabilities in localStorage", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const test = harness();
    test.controller.start();
    await vi.advanceTimersByTimeAsync(50_000);
    test.controller.stop();
    expect(setItem).not.toHaveBeenCalled();
  });

  it("invalidates only once for repeated revisions and realigns once when subscription rows disappear", async () => {
    const test = harness();
    test.controller.start();
    await vi.advanceTimersByTimeAsync(0);
    const emit = test.connect.mock.calls[0]?.[1];
    expect(emit).toBeDefined();
    const first = [{ scopeKind: "store", scopeId: "store-a", topic: "orders", revision: "revision-1" }] as const;
    emit?.(first);
    test.onChange.mockClear();
    emit?.(first);
    expect(test.onChange).not.toHaveBeenCalled();
    emit?.([{ scopeKind: "store", scopeId: "store-a", topic: "orders", revision: "revision-2" }]);
    expect(test.onChange).toHaveBeenCalledTimes(1);
    test.onChange.mockClear();
    emit?.([]);
    expect(test.onChange).toHaveBeenCalledTimes(1);
    expect(test.onChange).toHaveBeenCalledWith([]);
    emit?.([]);
    expect(test.onChange).toHaveBeenCalledTimes(1);
    test.controller.stop();
  });

  it("closes the previous transport and ignores late callbacks when the scope fingerprint changes", async () => {
    const changed: Access = { ...access("changed-capability"), query: { ...access().query, capability: "changed-capability", queryFingerprint: "scope-fingerprint-b" } };
    const authorize = vi.fn<Options["authorize"]>().mockResolvedValueOnce(access()).mockResolvedValue(changed);
    const test = harness(authorize);
    test.controller.start();
    await vi.advanceTimersByTimeAsync(0);
    const previous = test.connect.mock.calls[0];
    test.controller.refresh();
    await vi.advanceTimersByTimeAsync(0);
    expect(test.close).toHaveBeenCalledTimes(1);
    expect(test.connect).toHaveBeenCalledTimes(2);
    expect(test.connect.mock.calls[1]?.[0]).toEqual(changed);
    test.onChange.mockClear();
    test.onState.mockClear();
    previous?.[1]([{ scopeKind: "store", scopeId: "store-a", topic: "orders", revision: "late" }]);
    previous?.[2]("live");
    expect(test.onChange).not.toHaveBeenCalled();
    expect(test.onState).not.toHaveBeenCalled();
    test.controller.stop();
  });

  it("realigns once at nextBoundaryAt without periodic data reads", async () => {
    const bounded = { ...access(), nextBoundaryAt: epoch + 10_000 };
    const test = harness(vi.fn<Options["authorize"]>().mockResolvedValue(bounded));
    test.controller.start();
    await vi.advanceTimersByTimeAsync(9_999);
    expect(test.onChange).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(test.onChange).toHaveBeenCalledTimes(1);
    expect(test.onChange).toHaveBeenCalledWith([]);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(test.onChange).toHaveBeenCalledTimes(1);
    test.controller.stop();
  });

  it("cancels the nextBoundaryAt timer on stop", async () => {
    const bounded = { ...access(), nextBoundaryAt: epoch + 10_000 };
    const test = harness(vi.fn<Options["authorize"]>().mockResolvedValue(bounded));
    test.controller.start();
    await vi.advanceTimersByTimeAsync(0);
    test.controller.stop();
    test.onChange.mockClear();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(test.onChange).not.toHaveBeenCalled();
    expect(test.authorize).toHaveBeenCalledTimes(1);
  });

  it.each([401, 403])("closes and invalidates on authorization revocation %s without further retries", async (status) => {
    const denied = Object.assign(new Error("Authorization revoked"), { status });
    const authorize = vi.fn<Options["authorize"]>().mockResolvedValueOnce(access()).mockRejectedValue(denied);
    const test = harness(authorize);
    test.controller.start();
    await vi.advanceTimersByTimeAsync(0);
    test.onChange.mockClear();
    test.controller.refresh();
    await vi.advanceTimersByTimeAsync(0);
    expect(test.close).toHaveBeenCalledTimes(1);
    expect(test.onChange).toHaveBeenCalledWith([]);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(authorize).toHaveBeenCalledTimes(2);
    test.controller.stop();
  });

  it("retries only authorization after 503 with progressive delays capped at thirty seconds", async () => {
    const attemptedAt: number[] = [];
    const unavailable = Object.assign(new Error("Realtime temporarily unavailable"), { status: 503 });
    const authorize = vi.fn<Options["authorize"]>(async () => {
      attemptedAt.push(Date.now());
      if (attemptedAt.length === 1) return access("long-lived", epoch + 600_000);
      throw unavailable;
    });
    const test = harness(authorize);
    test.controller.start();
    await vi.advanceTimersByTimeAsync(0);
    test.controller.refresh();
    await vi.advanceTimersByTimeAsync(999);
    expect(authorize).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(authorize).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(120_000);
    const retryDelays = attemptedAt.slice(2).map((at, index) => at - attemptedAt[index + 1]);
    expect(retryDelays[0]).toBe(1_000);
    expect(retryDelays.length).toBeGreaterThan(3);
    for (let index = 0; index < retryDelays.length; index += 1) {
      expect(retryDelays[index]).toBeGreaterThanOrEqual(1_000);
      expect(retryDelays[index]).toBeLessThanOrEqual(30_000);
      if (index > 0) expect(retryDelays[index]).toBeGreaterThanOrEqual(retryDelays[index - 1]);
    }
    expect(retryDelays.some((delay) => delay > 1_000)).toBe(true);
    expect(test.onChange).not.toHaveBeenCalled();
    expect(test.connect).toHaveBeenCalledTimes(1);
    test.controller.stop();
    const attempts = authorize.mock.calls.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(authorize).toHaveBeenCalledTimes(attempts);
  });
});
