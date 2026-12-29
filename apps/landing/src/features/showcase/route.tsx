import type { TopicPage } from "@pizzaos/domain";
import { GoogleTag } from "../../../app/google-tag";
import { MicrosoftClarity } from "../../../app/microsoft-clarity";
import { createLandingJsonLd, landingSiteUrl } from "../../../app/seo";
import Script from "next/script";
import {
  IUBENDA_SCRIPT_SRC,
  IUBENDA_WIDGET_SCRIPT_SRC,
} from "../home/policy-links";
import { notFound } from "next/navigation";
import { cookies, headers } from "next/headers";
import { getOrigins, readSite, siteMetadata } from "./server";
import { personalize } from "./attribution";
import { Showcase } from "./showcase";
import { readLandingAttribution } from "../home/acquisition-analytics";

type Props = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};
export function metadata(catalog: boolean, comparison = false) {
  return async ({ searchParams }: Props) =>
    (await searchParams).preview === "1"
      ? { robots: { index: false, follow: false } }
      : siteMetadata(catalog, comparison);
}
export function page(catalog: boolean, comparison = false, topic?: TopicPage) {
  return async function Page({ searchParams }: Props) {
    const params = await searchParams;
    const preview = params.preview === "1";
    const { content, revision } = await readSite();
    if (
      (catalog || comparison) &&
      !preview &&
      !content.sections.some(
        (s) => s.visible && s.id === (comparison ? "pricing" : "catalog"),
      )
    )
      notFound();
    const jar = await cookies();
    const saved = jar.get("pizzaos-variant")?.value;
    const seed =
      saved && /^[a-f0-9-]{36}$/.test(saved) ? saved : crypto.randomUUID();
    const site =
      preview || comparison || topic
        ? { content, assignments: [] }
        : personalize(content, seed, catalog);
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params))
      if (typeof value === "string" && key.startsWith("utm_"))
        query.set(key, value.slice(0, 250));
    const utm = readLandingAttribution(query.toString());
    const {
      utm_source: source,
      utm_medium: medium,
      utm_campaign: campaign,
    } = utm;
    const campaignQuery = Object.keys(utm).length
      ? "?" + new URLSearchParams(utm).toString()
      : "";
    const jsonLd = topic ? {
      "@context": "https://schema.org",
      "@type": "WebPage",
      name: topic.title,
      description: topic.description,
      url: new URL("/" + topic.slug, landingSiteUrl).href,
      inLanguage: "it-IT",
      about: { "@type": "SoftwareApplication", name: "PizzaOS", url: landingSiteUrl.href },
    } : createLandingJsonLd(
      content,
      comparison ? "comparison" : catalog ? "catalog" : "home",
    );
    return (
      <>
        <Showcase
          campaignQuery={campaignQuery}
          content={{
            ...site.content,
            pages: site.content.pages.filter(p => p.visible),
            experiments: [],
            sections: site.content.sections.filter((s) => s.visible),
          }}
          topicId={topic?.id}
          catalog={catalog}
          comparison={comparison}
          preview={preview}
          origins={getOrigins((await headers()).get("host"))}
          seed={seed}
          attribution={{
            revision,
            assignments: site.assignments,
            source,
            medium,
            campaign,
          }}
        />
        {!preview && (
          <>
            <script
              type="application/ld+json"
              dangerouslySetInnerHTML={{
                __html: JSON.stringify(jsonLd).replaceAll("<", "\\u003c"),
              }}
            />
            <GoogleTag />
            <MicrosoftClarity />
            <Script
              id="iubenda-widget"
              src={IUBENDA_WIDGET_SCRIPT_SRC}
              strategy="afterInteractive"
            />
            <Script
              id="iubenda-embed"
              src={IUBENDA_SCRIPT_SRC}
              strategy="afterInteractive"
            />
          </>
        )}
      </>
    );
  };
}
