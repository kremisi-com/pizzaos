import { createHmac } from "node:crypto";
import { cache } from "react";
import type { Metadata } from "next";
import { defaultSiteContent, type SiteSnapshot } from "@pizzaos/domain";
import { createDemoSuccessLinks } from "../home/demo-links";

export function siteCredential() {
  const secret = process.env.PIZZAOS_DEMO_HANDOFF_SECRET?.trim();
  return secret && secret.length >= 32
    ? createHmac("sha256", secret).update("pizzaos:site-proxy:v1").digest("hex")
    : "";
}
export const siteService = () =>
  siteCredential() &&
  (process.env.PIZZAOS_SERVICE_URL ||
    (process.env.VERCEL_ENV === "production" ? "https://api.pizzaos.app" : undefined));
export function serviceHeaders() {
  return { "x-pizzaos-origin": getOrigins().admin, "x-pizzaos-proxy-secret": siteCredential() };
}

export const readSite = cache(async (): Promise<SiteSnapshot> => {
  const base = siteService();
  if (base) {
    try {
      const response = await fetch(new URL("/v1/site", base), {
        headers: serviceHeaders(),
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(3000),
      });
      if (response.ok) {
        const result: SiteSnapshot = await response.json();
        if (Array.isArray(result.content?.sections) && Number.isInteger(result.revision)) return result;
      }
    } catch {
      /* Do not replace a published offer with a different price. */
    }
  }
  if (base || process.env.VERCEL_ENV === "production") {
    throw new Error("Listino non disponibile. Riprova tra poco.");
  }
  return { revision: 0, content: defaultSiteContent };
});

export function getOrigins() {
  const [client, admin] = createDemoSuccessLinks({
    clientHref: process.env.LINK_CLIENT,
    adminHref: process.env.LINK_ADMIN,
  });
  return { client: new URL(client.href).origin, admin: new URL(admin.href).origin };
}

export async function siteMetadata(catalog: boolean, comparison = false): Promise<Metadata> {
  const {
    content: { seo },
  } = await readSite();
  const url = comparison ? "/confronta-piani" : catalog ? "/funzionalita" : "/";
  const title = comparison ? "Confronta tutti i piani | " + seo.title : catalog ? "Funzionalità | " + seo.title : seo.title;
  const description = seo.description;
  const images = [seo.image || "/social/og-image.png"];
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: url, languages: { "it-IT": url } },
    openGraph: { title, description, images, type: "website", siteName: "PizzaOS", locale: "it_IT", url },
    twitter: { card: "summary_large_image", title, description, images },
  };
}
