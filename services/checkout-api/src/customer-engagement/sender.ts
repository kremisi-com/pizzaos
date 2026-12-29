import { createHash } from "node:crypto";
import { request } from "node:https";
import { createConnection, type Socket } from "node:net";
import nodemailer from "nodemailer";
import type SMTPTransport from "nodemailer/lib/smtp-transport";
import * as webPush from "web-push";
import type { Pool } from "pg";
import { validatePushSubscription } from "../order-push";
import type { OrderPushSubscription } from "../order-push";
import { readOrderPushConfiguration } from "../order-push/sender";
import type { EngagementRepository } from "./repository";
import type { CustomerCampaignSender } from "./contract";

type Outcome = "sent" | "rejected" | "uncertain";
interface Receipt { outcome: Outcome; }
interface PendingReceipt { outcome: Outcome | null; }
export function createCustomerCampaignSender(options: {
  pool: Pool; repository: EngagementRepository; env: Record<string, string | undefined>;
  isSessionActive(sessionId: string, customerId: string): Promise<boolean>;
  allowEmailRecipient?(recipient: string): Promise<boolean>;
}): CustomerCampaignSender & { close(): void } {
  const { env, pool, repository } = options;
  const mode = env.MARKETING_EMAIL_MODE ?? "test";
  if (!["test", "test_open", "live"].includes(mode) || mode === "live" && env.PIZZAOS_ENVIRONMENT !== "production" || mode === "test_open" && env.PIZZAOS_ENVIRONMENT !== "test") throw new Error("Configurazione marketing non valida.");
  const recipients = (env.MARKETING_TEST_RECIPIENTS ?? "").split(",").map(item => item.trim().toLowerCase()).filter(Boolean);
  if (recipients.some(item => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(item) || item.includes("*"))) throw new Error("Destinatari marketing test non validi.");
  const from = env.MARKETING_EMAIL_FROM;
  const smtpUrl = env.MARKETING_SMTP_URL;
  if ((from === undefined) !== (smtpUrl === undefined)) throw new Error("Configurazione SMTP marketing incompleta.");
  if (from && !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(from)) throw new Error("Mittente marketing non valido.");
  if (smtpUrl && !["smtp:", "smtps:"].includes(new URL(smtpUrl).protocol)) throw new Error("Configurazione SMTP marketing non valida.");
  const smtp = smtpUrl ? new URL(smtpUrl) : null;
  const active = new Set<() => void>(); let closed = false;
  const pushConfiguration = env.MARKETING_PUSH_ENABLED === "true" ? readOrderPushConfiguration(env) : null;
  const allow = (email: string) => mode !== "test" || recipients.includes(email.toLowerCase());
  async function sendEmail(input: Parameters<CustomerCampaignSender["send"]>[0]): Promise<Outcome> {
    if (!smtp || !from || closed) return "rejected";
    let socket: Socket | undefined; let finished = false;
    return new Promise<Outcome>(resolve => {
      const finish = (result: Outcome) => { if (finished) return; finished = true; clearTimeout(deadline); active.delete(cancel); socket?.destroy(); transport.close(); resolve(result); };
      const cancel = () => finish("uncertain");
      const configuration: SMTPTransport.Options = {
        host: smtp.hostname, port: Number(smtp.port || (smtp.protocol === "smtps:" ? 465 : 587)), secure: smtp.protocol === "smtps:",
        auth: smtp.username ? { user: decodeURIComponent(smtp.username), pass: decodeURIComponent(smtp.password) } : undefined,
        ignoreTLS: smtp.searchParams.get("ignoreTLS") === "true", requireTLS: smtp.searchParams.get("requireTLS") === "true",
        connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 30000, logger: false, debug: false,
        getSocket(_configuration, callback) {
          if (finished) { callback(new Error("Invio interrotto."), undefined); return; }
          const connection = createConnection({ host: smtp.hostname.replace(/^\[|\]$/g, ""), port: Number(smtp.port || (smtp.protocol === "smtps:" ? 465 : 587)) }); socket = connection;
          const fail = (error: Error) => { connection.removeListener("connect", connected); callback(error, undefined); };
          const connected = () => { connection.removeListener("error", fail); callback(null, { connection }); };
          connection.once("error", fail); connection.once("connect", connected);
        }
      };
      const transport = nodemailer.createTransport(configuration);
      const deadline = setTimeout(cancel, 30000); active.add(cancel);
      void transport.sendMail({ from, to: input.customer.email, subject: input.title, text: input.promotion ? `${input.body}\n\n${input.promotion.url}` : input.body, messageId: `<marketing-${createHash("sha256").update(input.key).digest("hex")}@pizzaos.app>` }).then(result => {
        finish(result.accepted.some((recipient: string | { address: string }) => (typeof recipient === "string" ? recipient : recipient.address).toLowerCase() === input.customer.email.toLowerCase()) ? "sent" : "rejected");
      }).catch((error: unknown) => { finish(error && typeof error === "object" && "responseCode" in error && typeof error.responseCode === "number" && error.responseCode >= 400 && error.responseCode < 600 ? "rejected" : "uncertain"); });
    });
  }
  async function email(customerId: string) { const result = await pool.query<{ email: string }>("SELECT email FROM users WHERE id::text=$1", [customerId]); return result.rows[0]?.email ?? ""; }
  async function subscriptions(storeId: string, customerId: string) {
    const result = await pool.query<{ value: OrderPushSubscription }>("SELECT document->'value' AS value FROM ordering_entity_records WHERE namespace='ordering-orderPush-subscriptions' AND store_id=$1 AND customer_id=$2 ORDER BY id", [storeId, customerId]);
    const active: OrderPushSubscription[] = [];
    for (const { value } of result.rows) if (value.marketing && !value.riderId && value.active && await options.isSessionActive(value.sessionId, customerId)) active.push(value);
    return active;
  }
  async function sendPush(subscription: OrderPushSubscription, payload: { title: string; body: string; kind: "marketing"; storeId: string; tag: string; promotionId?: string }): Promise<Outcome> {
    if (!pushConfiguration) return "rejected";
    validatePushSubscription(subscription.subscription);
    const details = webPush.generateRequestDetails(subscription.subscription, JSON.stringify(payload), { vapidDetails: { subject: pushConfiguration.subject, publicKey: pushConfiguration.publicKey, privateKey: pushConfiguration.privateKey }, TTL: 3600, urgency: "normal" });
    return new Promise(resolve => {
      const outgoing = request(details.endpoint, { method: details.method, headers: details.headers }, response => {
        response.resume(); response.on("error", () => finish("uncertain"));
        response.on("end", () => finish(response.statusCode && response.statusCode >= 200 && response.statusCode < 300 ? "sent" : response.statusCode && response.statusCode >= 400 && response.statusCode < 500 ? "rejected" : "uncertain"));
      });
      const deadline = setTimeout(() => { outgoing.destroy(); finish("uncertain"); }, 15000);
      function finish(outcome: Outcome) { clearTimeout(deadline); resolve(outcome); }
      outgoing.on("error", () => finish("uncertain")); outgoing.end(details.body);
    });
  }
  return {
    async available(storeId, customerId, channel) {
      const recipient = await email(customerId);
      if (closed || (channel === "email" && options.allowEmailRecipient ? !await options.allowEmailRecipient(recipient) : !allow(recipient))) return false;
      return channel === "email" ? Boolean(smtp && from) : Boolean(pushConfiguration && (await subscriptions(storeId, customerId)).length);
    },
    async send(input) {
      const current = await repository.read<PendingReceipt>("provider-receipt", input.key, { outcome: null });
      if (current.outcome !== null) return current.outcome;
      if (input.channel === "email" && options.allowEmailRecipient ? !await options.allowEmailRecipient(input.customer.email) : !allow(input.customer.email)) return "rejected";
      const claimed = await repository.transact<PendingReceipt, boolean>("provider-receipt", input.key, { outcome: null }, receipt => { if (receipt.outcome !== null) return false; receipt.outcome = "uncertain"; return true; });
      if (!claimed) return (await repository.read<Receipt>("provider-receipt", input.key, { outcome: "uncertain" })).outcome;
      let outcome: Outcome = "uncertain";
      if (input.channel === "email") {
        outcome = await sendEmail(input);
      } else {
        const active = await subscriptions(input.storeId, input.customer.id);
        if (!active.length || !pushConfiguration) outcome = "rejected";
        else {
          const results: Outcome[] = [];
          for (const subscription of active) results.push(await sendPush(subscription, { title: input.title, body: input.body, kind: "marketing", storeId: input.storeId, tag: input.key, ...(input.promotion ? { promotionId: input.promotion.id } : {}) }));
          outcome = results.includes("sent") ? "sent" : results.includes("uncertain") ? "uncertain" : "rejected";
        }
      }
      await repository.transact<Receipt, void>("provider-receipt", input.key, { outcome: "uncertain" }, receipt => { receipt.outcome = outcome; }); return outcome;
    },
    async reconcile(key) { return (await repository.read<Receipt>("provider-receipt", key, { outcome: "uncertain" })).outcome; },
    async attemptStatus(key) {
      return (await repository.read<PendingReceipt>("provider-receipt", key, { outcome: null })).outcome ?? "unattempted";
    },
    close() { closed = true; for (const cancel of active) cancel(); }
  };
}
