import type { DemoRequestIntent } from "./demo-request-mail";

export const googleTagId = "G-6SN8XE5KY1";

const attributionKeys = ["utm_source", "utm_medium", "utm_campaign", "utm_content"] as const;
export type LandingAttribution = Partial<Record<typeof attributionKeys[number], string>>;

/** Only public campaign tokens, never a full URL, lead fields, or authentication data. */
export function readLandingAttribution(search: string): LandingAttribution {
  const query = new URLSearchParams(search);
  const attribution: LandingAttribution = {};
  for (const key of attributionKeys) {
    const value = query.get(key);
    if (value && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,252}$/.test(value)) attribution[key] = value;
  }
  return attribution;
}

type AcquisitionEvent = "demo_form_open" | "generate_lead";
type AnalyticsParameters = LandingAttribution & { request_intent: DemoRequestIntent; send_to: string };
type AnalyticsWindow = Window & {
  pizzaosAcquisitionQueue?: { name: AcquisitionEvent; parameters: AnalyticsParameters }[];
  gtag?: (command: "event", name: AcquisitionEvent, parameters: AnalyticsParameters) => void;
};

/** Uses the existing Google tag and its consent settings; does not grant consent. */
export function trackDemoAcquisition(name: AcquisitionEvent, intent: DemoRequestIntent): void {
  if (typeof window === "undefined" || process.env.PIZZAOS_RELEASE_TARGET === "production") return;
  try {
    const analytics = window as AnalyticsWindow;
    const parameters: AnalyticsParameters = {
      ...readLandingAttribution(window.location.search),
      request_intent: intent,
      send_to: googleTagId,
    };
    if (analytics.gtag) {
      analytics.gtag("event", name, parameters);
    } else {
      // The bootstrap replays these after config, including when scripts load slowly.
      (analytics.pizzaosAcquisitionQueue ??= []).push({ name, parameters });
    }
  } catch {
    // Analytics must never prevent opening the form or confirming a successful lead.
  }
}
