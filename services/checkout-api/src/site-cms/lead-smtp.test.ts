// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { createSmtpOperationalEmailSender, EmailNotSubmittedError } from "../operational-emails";
import { leadDelivery, notifyLead } from "./notify-lead";

vi.mock("../operational-emails", () => ({
  createSmtpOperationalEmailSender: vi.fn(),
  EmailNotSubmittedError: class extends Error {},
}));
afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

const smtp = { smtpUrl: "smtp://localhost:1025", emailFrom: "info@pizzaos.app" };
const env = { VERCEL_ENV: "production", KREMISI_MAIL_ENDPOINT: "https://mail.example.test" };
it("isola il trasporto commerciale dal Pilota, dalla Sandbox e dalle anteprime", () => {
  const config = { ...smtp, releaseTarget: "production" } as const;
  expect(leadDelivery(config, env)).toEqual(smtp);
  expect(leadDelivery(config, { ...env, VERCEL_ENV: "preview" })).toBeUndefined();
  expect(leadDelivery({ ...smtp, releaseTarget: "sandbox" }, env)).toBeUndefined();
  expect(leadDelivery({ ...smtp, releaseTarget: "pilot" }, env)).toBe(env.KREMISI_MAIL_ENDPOINT);
});

const input = { kind: "contact", requestId: "req", name: "Anna", contact: "anna@example.test",
  store: "Pizza", message: "Domanda\r\nBcc: other@example.test" } as const;
it.each(["demo", "contact", "chains", "waitlist"] as const)("invia %s solo a info, senza dati utente nelle intestazioni", async kind => {
  const send = vi.fn().mockResolvedValue(undefined);
  vi.mocked(createSmtpOperationalEmailSender).mockReturnValue({ send });
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  expect(await notifyLead({ ...input, kind }, smtp)).toBe(true);
  expect(send).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledWith({
    from: smtp.emailFrom, to: "info@pizzaos.app", messageId: expect.stringMatching(/^<[a-f0-9-]+@pizzaos\.app>$/),
    subject: "Nuovo messaggio contatti PizzaOS", text: expect.stringContaining(input.message),
  });
  expect(send.mock.calls[0][0].text).toContain(input.contact);
  expect(send.mock.calls[0][0].text).toContain("Nome pizzeria — Pizza");
  expect(fetch).not.toHaveBeenCalled();
});
it("ritenta solo un invio certamente non accettato", async () => {
  const send = vi.fn().mockRejectedValueOnce(new EmailNotSubmittedError()).mockResolvedValueOnce(undefined);
  vi.mocked(createSmtpOperationalEmailSender).mockReturnValue({ send });
  expect(await notifyLead(input, smtp)).toBe(true);
  expect(send).toHaveBeenCalledTimes(2);
  expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
});
it("non reinvia dopo esito incerto e contiene gli errori SMTP", async () => {
  const send = vi.fn().mockRejectedValue(new Error("timeout"));
  vi.mocked(createSmtpOperationalEmailSender).mockReturnValue({ send });
  expect(await notifyLead(input, smtp)).toBe(false);
  expect(send).toHaveBeenCalledTimes(1);
  vi.mocked(createSmtpOperationalEmailSender).mockImplementation(() => { throw new Error("config"); });
  expect(await notifyLead(input, smtp)).toBe(false);
});
