import { createHmac, createPrivateKey, sign } from "node:crypto";
import { deployedDestinations, publicLandingRequested } from "../showcase/destinations";

export interface DemoHandoff {
  readonly action: string;
  readonly pass: string;
}

export interface DemoAccess {
  readonly client: DemoHandoff;
  readonly admin: DemoHandoff;
}

function publicPocSigningKey() {
  const value = process.env.PIZZAOS_POC_PRIVATE_KEY?.trim();
  if (!value || value === process.env.PIZZAOS_SITE_PROXY_SECRET?.trim()) return undefined;
  try {
    const pem = Buffer.from(value, "base64");
    if (pem.toString("base64") !== value || !pem.toString("utf8").startsWith("-----BEGIN PRIVATE KEY-----")) return undefined;
    const key = createPrivateKey({ key: pem, format: "pem", type: "pkcs8" });
    return key.asymmetricKeyType === "ed25519" ? key : undefined;
  } catch {
    return undefined;
  }
}

export function publicPocReady() {
  return publicPocSigningKey() !== undefined;
}

/** Called by the landing server after the existing lead submission succeeds. */
export function createDemoAccess(host?: string | null): DemoAccess | undefined {
  if (publicLandingRequested()) {
    const key = publicPocSigningKey();
    if (!key || host?.toLowerCase() !== "www.pizzaos.app") return undefined;
    return demoPasses(deployedDestinations(host), payload => sign(null, Buffer.from(payload), key).toString("base64url"));
  }
  const secret = process.env.PIZZAOS_DEMO_HANDOFF_SECRET?.trim();
  if (!secret || secret.length < 32) return undefined;
  return signDemoPasses(secret, deployedDestinations(host));
}

export function signDemoPasses(secret: string, links: { client: string; admin: string }): DemoAccess {
  return demoPasses(links, payload => createHmac("sha256", secret).update(payload).digest("base64url"));
}

function demoPasses(links: { client: string; admin: string }, signatureFor: (claim: string) => string): DemoAccess {
  const expires = Date.now() + 10 * 60 * 1000;
  const grant = (href: string): DemoHandoff => {
    const { origin } = new URL(href);
    const claim = Buffer.from(JSON.stringify({ purpose: "landing-demo", origin, expires })).toString("base64url");
    const signature = signatureFor(claim);
    return { action: new URL("/api/pilot/auth/demo/handoff", origin).href, pass: `${claim}.${signature}` };
  };
  return { client: grant(links.client), admin: grant(links.admin) };
}
