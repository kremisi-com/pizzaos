// @vitest-environment node
import rateLimit from "@fastify/rate-limit";
import Fastify from "fastify";
import { describe, expect, it, vi } from "vitest";
import type { PhoneVerification } from "@pizzaos/domain";
import { registerPhoneVerificationRoutes } from "./index";
import { authorizeOrderingSiteRoute } from "../ordering-sites";
import type { OrderingRepository } from "../ordering-contract";

describe("phone verification network identity", () => {
  it("allows the account verification flow on tenant and hidden sites while retaining tenant query isolation", async () => {
    const challenge: PhoneVerification = { id: "challenge", phone: "+393331234567", expectedPhone: "", channel: "sms", status: "pending", expiresAt: "2030-01-01T12:10:00Z", resendAt: "2030-01-01T12:01:00Z" };
    const repository: OrderingRepository = { transact: async () => { throw new Error("Account verification must not read another tenant resource"); } };
    const app = Fastify();
    await app.register(rateLimit, { max: 5 });
    app.addHook("preHandler", request => authorizeOrderingSiteRoute(request, { storeId: "store", name: "Sede", hidden: true }, { domain: "pizzaos.test", origins: [], repository }, async () => "alice"));
    registerPhoneVerificationRoutes(app, { authenticate: async () => ({ id: "alice", name: "Alice", email: "alice@example.test" }), verifications: { start: async () => challenge, get: async () => challenge, check: async () => challenge } });
    try {
      expect((await app.inject({ method: "POST", url: "/v1/pilot/phone-verifications", payload: { storeId: "other-store", requestId: "x", phone: challenge.phone, expectedPhone: "", channel: "sms" } })).statusCode).toBe(404);
      expect((await app.inject({ method: "POST", url: "/v1/pilot/phone-verifications", payload: { requestId: "request", phone: challenge.phone, expectedPhone: "", channel: "sms" } })).statusCode).toBe(200);
      expect((await app.inject({ method: "GET", url: "/v1/pilot/phone-verifications/challenge" })).statusCode).toBe(200);
      expect((await app.inject({ method: "POST", url: "/v1/pilot/phone-verifications/challenge/check", payload: { code: "123456" } })).statusCode).toBe(200);
      expect((await app.inject({ method: "GET", url: "/v1/pilot/phone-verifications/challenge?storeId=other-store" })).statusCode).toBe(404);
      expect((await app.inject({ method: "GET", url: "/v1/pilot/phone-verifications/challenge" })).statusCode).toBe(429);
    } finally { await app.close(); }
  });
  it("uses the trusted proxy network digest rather than merging all Vercel clients into one IP", async () => {
    const challenge: PhoneVerification = { id: "challenge", phone: "+393331234567", expectedPhone: "", channel: "sms", status: "pending", expiresAt: "2030-01-01T12:10:00Z", resendAt: "2030-01-01T12:01:00Z" };
    const start = vi.fn(async () => challenge);
    const app = Fastify();
    registerPhoneVerificationRoutes(app, { authenticate: async () => ({ id: "alice", name: "Alice", email: "alice@example.test" }), verifications: { start, get: async () => challenge, check: async () => challenge } });
    try {
      const input = { requestId: "request", phone: challenge.phone, expectedPhone: "", channel: "sms" };
      const network = "a".repeat(64);
      const response = await app.inject({ method: "POST", url: "/v1/pilot/phone-verifications", headers: { "x-pizzaos-client-network": network }, payload: input });
      expect(response.statusCode).toBe(200);
      expect(response.headers["cache-control"]).toBe("no-store");
      expect(start).toHaveBeenLastCalledWith(expect.objectContaining({ id: "alice" }), input, network);
      await app.inject({ method: "POST", url: "/v1/pilot/phone-verifications", headers: { "x-pizzaos-client-network": "not-a-trusted-digest" }, payload: input });
      expect(start).toHaveBeenLastCalledWith(expect.objectContaining({ id: "alice" }), input, "127.0.0.1");
    } finally { await app.close(); }
  });
});
