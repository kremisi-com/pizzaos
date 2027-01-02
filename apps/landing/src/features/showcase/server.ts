import { createHmac } from "node:crypto";
import { cache } from "react";
import type { Metadata } from "next";
import { defaultSiteContent, type TopicPage, type SiteSnapshot } from "@pizzaos/domain";
import { landingSiteUrl, landingSocialImage } from "../../../app/seo";
import { deployedDestinations, publicLandingRequested } from "./destinations";
import { notFound } from "next/navigation";
import { isSandbox } from "./sandbox";

export function siteCredential() {
  const secret = publicLandingRequested()
    ? process.env.PIZZAOS_SITE_PROXY_SECRET?.trim() : process.env.PIZZAOS_DEMO_HANDOFF_SECRET?.trim();
  return secret && secret.length >= 32
    ? createHmac("sha256", secret).update("pizzaos:site-proxy:v1").digest("hex")
    : "";
}
export const siteService = () =>
  siteCredential() &&
  deployedDestinations().api;
export function serviceHeaders() {
  return { "x-pizzaos-origin": getOrigins().cms, "x-pizzaos-proxy-secret": siteCredential() };
}

export const readSite = cache(async (): Promise<SiteSnapshot> => {
  if (isSandbox()) notFound();
  const base = siteService();
  const unavailable = () => new Error("Listino non disponibile. Riprova tra poco.");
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
      // Do not surface transport details or replace the published offer.
      throw unavailable();
    }
  }
  if (base || publicLandingRequested() || process.env.VERCEL_ENV === "production") {
    throw unavailable();
  }
  return { revision: 0, content: defaultSiteContent };
});

export function getOrigins(host?: string | null) {
  const { admin, client, cms, registration } = deployedDestinations(host);
  return { admin, client, cms, registration };
}

export async function siteMetadata(catalog: boolean, comparison = false, page?: TopicPage): Promise<Metadata> {
  const {
    content: { seo },
  } = await readSite();
  const url = page ? "/" + page.slug : comparison ? "/confronta-piani" : catalog ? "/funzionalita" : "/";
  const title = page ? page.seoTitle : comparison ? "Confronta tutti i piani | " + seo.title : catalog ? "Funzionalità | " + seo.title : seo.title;
  const description = page?.description ?? seo.description;
  const lead = page?.sections[0];
  const image = new URL(lead?.image || seo.image || landingSocialImage.url, landingSiteUrl);
  const alt = lead?.image ? lead.alt : seo.image ? title : landingSocialImage.alt;
  const images = [{ url: image.href, alt }];
  const type = /\.jpe?g$/i.test(image.pathname) ? "image/jpeg"
    : /\.png$/i.test(image.pathname) ? "image/png"
    : /\.webp$/i.test(image.pathname) ? "image/webp" : [];

  return {
    title: { absolute: title },
    other: {
      "og:image:secure_url": image.protocol === "https:" ? image.href : [],
      "og:image:type": type,
      "twitter:image:alt": alt,
    },
    description,
    alternates: { canonical: url, languages: { "it-IT": url } },
    openGraph: { title, description, images, type: "website", siteName: "PizzaOS", locale: "it_IT", url },
    twitter: { card: "summary_large_image", title, description, images: [image.href] },
  };
}
