// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { notifyLead } from "./notify-lead";

afterEach(() => vi.unstubAllGlobals());
const endpoint = "https://mail.example.test";
it.each(["demo", "waitlist", "chains", "contact"] as const)(
  "notifica %s una sola volta al primo successo",
  async (kind) => {
    const send = vi.fn().mockResolvedValue(Response.json({ success: true }));
    vi.stubGlobal("fetch", send);
    expect(
      await notifyLead(
        {
          kind,
          requestId: "req",
          name: "Anna",
          contact: "anna@example.test",
          message: "Info",
          store: "Pizza",
        },
        endpoint,
      ),
    ).toBe(true);
    expect(send).toHaveBeenCalledTimes(1);
    const fields: URLSearchParams = send.mock.calls[0][1].body;
    expect(fields.get("message")).toContain("Pizza");
    expect(fields.get("emailOrPhone")).toBe("anna@example.test");
  },
);
it("limita i tentativi senza propagare il guasto", async () => {
  const send = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ success: false }))
    .mockRejectedValue(new Error("timeout"));
  vi.stubGlobal("fetch", send);
  expect(
    await notifyLead(
      {
        kind: "contact",
        requestId: "req",
        name: "",
        contact: "+39123456789",
        message: "",
      },
      endpoint,
    ),
  ).toBe(false);
  expect(send).toHaveBeenCalledTimes(2);
});
