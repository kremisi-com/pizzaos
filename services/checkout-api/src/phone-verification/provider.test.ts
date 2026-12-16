// @vitest-environment node
import { runtimeIntegrationDefinitions } from "../platform-integrations/configuration";
import { describe, expect, it, vi } from "vitest";
import { createMetaVerificationSender, readMetaVerificationConfiguration, createTwilioVerificationProvider, readPhoneVerificationConfiguration } from "./provider";

const configuration = readPhoneVerificationConfiguration({ TWILIO_ACCOUNT_SID: `AC${"a".repeat(32)}`, TWILIO_AUTH_TOKEN: "test-server-token", TWILIO_VERIFY_SERVICE_SID: `VA${"b".repeat(32)}` });
it("keeps live service IDs and credentials out of production sandbox", () => {
  const live = { TWILIO_ACCOUNT_SID: configuration.accountSid, TWILIO_AUTH_TOKEN: configuration.authToken,
    TWILIO_VERIFY_SERVICE_SID: configuration.serviceSid, META_WHATSAPP_PHONE_NUMBER_ID: "123",
    META_WHATSAPP_ACCESS_TOKEN: "server-token", PHONE_VERIFICATION_OTP_SECRET: "x".repeat(32),
    META_WHATSAPP_AUTH_TEMPLATE: "otp", META_WHATSAPP_API_VERSION: "v26.0" };
  const duplicate = Object.fromEntries(Object.entries(live).map(([key, value]) => ["SANDBOX_" + key, " " + value + " "]));
  const definitions = runtimeIntegrationDefinitions({ ...live, ...duplicate }, { environment: "production" });
  expect(definitions.find(item => item.id === "twilio_sms")).toMatchObject({ requirements: [],
    sandboxRequirements: expect.arrayContaining(["SANDBOX_TWILIO_VERIFY_SERVICE_SID", "SANDBOX_TWILIO_AUTH_TOKEN"]) });
  expect(definitions.find(item => item.id === "meta_whatsapp")).toMatchObject({ requirements: [],
    sandboxRequirements: expect.arrayContaining(["SANDBOX_META_WHATSAPP_PHONE_NUMBER_ID", "SANDBOX_META_WHATSAPP_ACCESS_TOKEN"]) });
});
describe("Twilio Verify adapter", () => {
  it("sends Italian OTP via SMS and checks the exact provider verification", async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ sid: `VE${"c".repeat(32)}` })).mockResolvedValueOnce(Response.json({ status: "approved" }));
    const provider = createTwilioVerificationProvider(configuration, request);
    const started = await provider.start("+393331234567", "sms");
    expect(await provider.check(started.id, "123456")).toBe(true);
    expect(request.mock.calls[0]?.[0]).toBe(`https://verify.twilio.com/v2/Services/${configuration.serviceSid}/Verifications`);
    const send = new URLSearchParams(String(request.mock.calls[0]?.[1]?.body));
    expect(Object.fromEntries(send)).toEqual({ To: "+393331234567", Channel: "sms", Locale: "it" });
    const check = new URLSearchParams(String(request.mock.calls[1]?.[1]?.body));
    expect(Object.fromEntries(check)).toEqual({ VerificationSid: started.id, Code: "123456" });
  });

  it("does not interpret missing provider resources as an expired or rejected verification", async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(new Response("resource absent", { status: 404 }));
    const provider = createTwilioVerificationProvider(configuration, request);
    await expect(provider.status?.(`VE${"c".repeat(32)}`)).rejects.toMatchObject({ code: "service_unavailable" });
  });

  it("keeps provider failures generic and does not expose response payloads", async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(new Response("sensitive provider payload", { status: 500 }));
    const provider = createTwilioVerificationProvider(configuration, request);
    await expect(provider.start("+393331234567", "sms")).rejects.not.toThrow("sensitive provider payload");
  });

  it("requires configured credentials and only allows configured channels", async () => {
    const request = vi.fn<typeof fetch>();
    const disabled = createTwilioVerificationProvider(readPhoneVerificationConfiguration({}), request);
    await expect(disabled.start("+393331234567", "sms")).rejects.toMatchObject({ code: "service_unavailable" });
    const sms = createTwilioVerificationProvider({ ...configuration, channels: ["sms"] }, request);
    await expect(sms.start("+393331234567", "whatsapp")).rejects.toMatchObject({ code: "invalid_input" });
    expect(request).not.toHaveBeenCalled();
  });
});

describe("Meta Cloud API", () => {
  const config = readMetaVerificationConfiguration({
    META_WHATSAPP_ACCESS_TOKEN: "fixture", META_WHATSAPP_PHONE_NUMBER_ID: "12345",
    META_WHATSAPP_AUTH_TEMPLATE: "fixture_otp", META_WHATSAPP_API_VERSION: "v23.0",
    PHONE_VERIFICATION_OTP_SECRET: "x".repeat(32),
  });

  it("sends the same Italian authentication code in body and copy button", async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ messages: [{ id: "wamid.fixture" }] }));
    const result = await createMetaVerificationSender(config, request).send("+393331234567", "012345");
    expect(result).toEqual({ id: "wamid.fixture" });
    const [url, options] = request.mock.calls[0]!;
    expect(url).toBe("https://graph.facebook.com/v23.0/12345/messages");
    expect(options).toMatchObject({ method: "POST", headers: { Authorization: "Bearer fixture" }, signal: expect.any(AbortSignal) });
    const parameters = [{ type: "text", text: "012345" }];
    expect(JSON.parse(String(options?.body))).toEqual({
      messaging_product: "whatsapp", to: "393331234567", type: "template",
      template: { name: "fixture_otp", language: { code: "it" }, components: [
        { type: "body", parameters }, { type: "button", sub_type: "url", index: "0", parameters },
      ] },
    });
  });

  it("blocks missing configuration and sanitizes failed or incomplete receipts", async () => {
    const request = vi.fn<typeof fetch>();
    await expect(createMetaVerificationSender(readMetaVerificationConfiguration({}), request).send("+393331234567", "012345")).rejects.toMatchObject({ code: "service_unavailable" });
    expect(request).not.toHaveBeenCalled();
    for (const status of [200, 401, 429, 503]) {
      request.mockResolvedValueOnce(Response.json({ error: "private-payload" }, { status }));
      await expect(createMetaVerificationSender(config, request).send("+393331234567", "012345")).rejects.toMatchObject({
        code: "service_unavailable", message: expect.not.stringContaining("private-payload"),
      });
    }
  });
});
