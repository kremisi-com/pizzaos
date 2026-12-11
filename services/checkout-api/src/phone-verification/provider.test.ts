// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { createTwilioVerificationProvider, readPhoneVerificationConfiguration } from "./provider";

const configuration = readPhoneVerificationConfiguration({ TWILIO_ACCOUNT_SID: `AC${"a".repeat(32)}`, TWILIO_AUTH_TOKEN: "test-server-token", TWILIO_VERIFY_SERVICE_SID: `VA${"b".repeat(32)}` });
describe("Twilio Verify adapter", () => {
  it("sends Italian OTP via the selected channel and checks the exact provider verification", async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ sid: `VE${"c".repeat(32)}` })).mockResolvedValueOnce(Response.json({ status: "approved" }));
    const provider = createTwilioVerificationProvider(configuration, request);
    const started = await provider.start("+393331234567", "whatsapp");
    expect(await provider.check(started.id, "123456")).toBe(true);
    expect(request.mock.calls[0]?.[0]).toBe(`https://verify.twilio.com/v2/Services/${configuration.serviceSid}/Verifications`);
    const send = new URLSearchParams(String(request.mock.calls[0]?.[1]?.body));
    expect(Object.fromEntries(send)).toEqual({ To: "+393331234567", Channel: "whatsapp", Locale: "it" });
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
