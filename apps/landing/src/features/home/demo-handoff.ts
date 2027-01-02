import { createHmac } from "node:crypto";
import { deployedDestinations, publicLandingRequested } from "../showcase/destinations";

export interface DemoHandoff {
  readonly action: string;
  readonly pass: string;
}

export interface DemoAccess {
  readonly client: DemoHandoff;
  readonly admin: DemoHandoff;
}

/** Called by the landing server after the existing lead submission succeeds. */
export function createDemoAccess(host?: string | null): DemoAccess | undefined {
  if (publicLandingRequested()) return undefined;
  const secret = process.env.PIZZAOS_DEMO_HANDOFF_SECRET?.trim();
  if (!secret || secret.length < 32) return undefined;
  return signDemoPasses(secret, deployedDestinations(host));
}

export function signDemoPasses(secret: string, links: { client: string; admin: string }): DemoAccess {
  const expires = Date.now() + 10 * 60 * 1000;
  const grant = (href: string): DemoHandoff => {
    const { origin } = new URL(href);
    const claim = Buffer.from(JSON.stringify({ purpose: "landing-demo", origin, expires })).toString("base64url");
    const signature = createHmac("sha256", secret).update(claim).digest("base64url");
    return { action: new URL("/api/pilot/auth/demo/handoff", origin).href, pass: `${claim}.${signature}` };
  };
  return { client: grant(links.client), admin: grant(links.admin) };
}
