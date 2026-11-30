import { request } from "node:https";
import { createECDH } from "node:crypto";
import * as webPush from "web-push";
import { validatePushSubscription, type OrderPushSender, type PushConfiguration } from "./index";

export function readOrderPushConfiguration(env: Record<string, string | undefined>): PushConfiguration | null {
  if (env.ORDER_PUSH_ENABLED !== "true") return null;
  const publicKey = env.ORDER_PUSH_VAPID_PUBLIC_KEY?.trim();
  const privateKey = env.ORDER_PUSH_VAPID_PRIVATE_KEY?.trim();
  const subject = env.ORDER_PUSH_VAPID_SUBJECT?.trim();
  if (!publicKey || !privateKey || !subject) throw new Error("Configurazione notifiche push incompleta.");
  // The provider validates EC key material at startup, never while confirming an order.
  webPush.getVapidHeaders("https://fcm.googleapis.com", subject, publicKey, privateKey, "aes128gcm");
  const key = createECDH("prime256v1"); key.setPrivateKey(Buffer.from(privateKey, "base64url"));
  if (key.getPublicKey().toString("base64url") !== publicKey) throw new Error("Configurazione notifiche push non valida.");
  return { publicKey, privateKey, subject };
}
export function createWebPushSender(configuration: PushConfiguration | null): OrderPushSender {
  return { async send(subscription, payload) {
    if (!configuration) throw new Error("Notifiche push non configurate.");
    validatePushSubscription(subscription);
    const details = webPush.generateRequestDetails(subscription, JSON.stringify(payload), {
      vapidDetails: { subject: configuration.subject, publicKey: configuration.publicKey, privateKey: configuration.privateKey },
      TTL: 3600, urgency: "normal", timeout: 15_000
    });
    // Abort the entire exchange, including a peer that sends an endless trickle of response bytes.
    // Native https.request never follows redirect responses.
    await new Promise<void>((resolve, reject) => {
      const outgoing = request(details.endpoint, { method: details.method, headers: details.headers }, response => {
        response.resume();
        response.on("error", fail);
        response.on("end", () => {
          clearTimeout(deadline);
          const statusCode = response.statusCode ?? 503;
          if (statusCode >= 200 && statusCode < 300) resolve();
          else reject(Object.assign(new Error("Invio notifiche non riuscito."), { statusCode, retryAfter: response.headers["retry-after"] }));
        });
      });
      const deadline = setTimeout(() => outgoing.destroy(new Error("Invio notifiche scaduto.")), 15_000);
      function fail(error: Error) { clearTimeout(deadline); reject(error); }
      outgoing.on("error", fail);
      outgoing.end(details.body);
    });
  } };
}
