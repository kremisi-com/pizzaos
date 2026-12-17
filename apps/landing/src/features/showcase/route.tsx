import { GoogleTag } from "../../../app/google-tag";
import { MicrosoftClarity } from "../../../app/microsoft-clarity";
import { createLandingJsonLd, landingSiteUrl } from "../../../app/seo";
import Script from "next/script";
import {
  IUBENDA_SCRIPT_SRC,
  IUBENDA_WIDGET_SCRIPT_SRC,
} from "../home/policy-links";
import { notFound } from "next/navigation";
import { cookies } from "next/headers";
import { getOrigins, readSite, siteMetadata } from "./server";
import { personalize } from "./attribution";
import { Showcase } from "./showcase";
import { readLandingAttribution } from "../home/acquisition-analytics";

type Props = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};
export function metadata(catalog: boolean) {
  return async ({ searchParams }: Props) =>
    (await searchParams).preview === "1"
      ? { robots: { index: false, follow: false } }
      : siteMetadata(catalog);
}
export function page(catalog: boolean) {
  return async function Page({ searchParams }: Props) {
    const params = await searchParams;
    const preview = params.preview === "1";
    const { content, revision } = await readSite();
    if (
      catalog &&
      !preview &&
      !content.sections.some((s) => s.visible && s.id === "catalog")
    )
      notFound();
    const jar = await cookies();
    const saved = jar.get("pizzaos-variant")?.value;
    const seed =
      saved && /^[a-f0-9-]{36}$/.test(saved) ? saved : crypto.randomUUID();
    const site = preview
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
    const jsonLd = createLandingJsonLd();
    jsonLd[1].description = content.seo.description;
    if (content.seo.image)
      jsonLd[1].image = new URL(content.seo.image, landingSiteUrl).href;
    return (
      <>
        <Showcase
          campaignQuery={campaignQuery}
          content={{
            ...site.content,
            experiments: [],
            sections: site.content.sections.filter((s) => s.visible),
          }}
          catalog={catalog}
          preview={preview}
          origins={getOrigins()}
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
