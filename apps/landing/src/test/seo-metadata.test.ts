import { defaultSiteContent } from "@pizzaos/domain";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolveLandingPath } from "./paths";
import {
  createLandingJsonLd,
  createLandingManifest,
  createLandingRobots,
  createLandingSitemap,
  landingMetadata,
  landingSeoDescription,
  landingSeoTitle,
  landingSocialImageUrl,
  landingViewport,
} from "../../app/seo";

describe("landing seo metadata", () => {
  it("defines crawlable Italian product metadata with social previews", () => {
    expect(landingMetadata.applicationName).toBe("PizzaOS");
    expect(landingMetadata.title).toMatchObject({
      default: landingSeoTitle,
    });
    expect(landingMetadata.description).toBe(landingSeoDescription);
    expect(landingMetadata.alternates?.canonical).toBe("/");
    expect(landingMetadata.alternates?.languages).toMatchObject({
      "it-IT": "/",
    });
    expect(landingMetadata.robots).toMatchObject({
      index: true,
      follow: true,
    });
    expect(JSON.stringify(landingMetadata.keywords)).toContain(
      "software pizzeria",
    );
    expect(JSON.stringify(landingMetadata.icons)).toContain(
      "/brand/icon-color.svg",
    );
    expect(landingMetadata.openGraph).toMatchObject({
      type: "website",
      locale: "it_IT",
      siteName: "PizzaOS",
    });
    expect(JSON.stringify(landingMetadata.openGraph)).toContain(
      "/social/og-image.png",
    );
    expect(JSON.stringify(landingMetadata.twitter)).toContain(
      "summary_large_image",
    );
    expect(JSON.stringify(landingMetadata.twitter)).toContain(
      landingSocialImageUrl,
    );
    expect(landingMetadata.other).toMatchObject({
      "og:image:secure_url": landingSocialImageUrl,
      "og:image:type": "image/png",
    });
  });

  it("exposes viewport, robots, sitemap, and manifest metadata routes", () => {
    const robots = createLandingRobots();
    const sitemap = createLandingSitemap(defaultSiteContent);
    const manifest = createLandingManifest();

    expect(landingViewport).toMatchObject({
      width: "device-width",
      initialScale: 1,
      themeColor: "#0A384F",
    });
    expect(robots).toMatchObject({
      rules: {
        userAgent: "*",
        allow: "/",
      },
      sitemap: "https://www.pizzaos.app/sitemap.xml",
    });
    expect(sitemap).toHaveLength(2);
    expect(sitemap[1]?.url).toBe("https://www.pizzaos.app/funzionalita");
    expect(sitemap[0]).toMatchObject({
      url: "https://www.pizzaos.app/",
      changeFrequency: "weekly",
      priority: 1,
    });
    expect(manifest).toMatchObject({
      name: "PizzaOS",
      short_name: "PizzaOS",
      lang: "it",
      start_url: "/",
      theme_color: "#0A384F",
    });
    expect(JSON.stringify(manifest.icons)).toContain("/favicon/icon-512.png");
  });

  it("include solo gli URL pubblici, anche dopo aver rinominato una pagina", () => {
    const content = structuredClone(defaultSiteContent);
    content.pages = [
      { id: "asporto", slug: "asporto", title: "Asporto", visible: true, seoTitle: "Asporto",
        description: "Asporto", intro: "Asporto", sections: [], faq: [], related: [] },
    ];
    content.pages.push({ ...content.pages[0], id: "forno", slug: "forno", visible: false });
    content.pages[0].slug = "nuovo-asporto";
    content.sections.find(s => s.id === "catalog")!.visible = false;
    expect(createLandingSitemap(content).map(entry => entry.url)).toEqual([
      "https://www.pizzaos.app/", "https://www.pizzaos.app/nuovo-asporto",
    ]);
  });

  it("ships a WhatsApp-friendly social sharing image", () => {
    const image = readFileSync(
      resolveLandingPath("public/social/og-image.png"),
    );

    expect(image.subarray(1, 4).toString("ascii")).toBe("PNG");
    expect(image.readUInt32BE(16)).toBe(1200);
    expect(image.readUInt32BE(20)).toBe(630);
    expect(image.byteLength).toBeLessThan(300_000);
  });

  it("defines structured data for search engines", () => {
    const content = structuredClone(defaultSiteContent);
    content.plans[0].priceCents = 4915;
    content.seo.description = "Descrizione pubblicata";
    const jsonLd = createLandingJsonLd(content, "home");

    expect(jsonLd).toHaveLength(2);
    expect(jsonLd[0]).toMatchObject({
      "@type": "Organization",
      name: "PizzaOS",
      url: "https://www.pizzaos.app/",
    });
    expect(jsonLd[1]).toMatchObject({
      "@type": "SoftwareApplication",
      name: "PizzaOS",
      inLanguage: "it-IT",
      image: landingSocialImageUrl,
      description: content.seo.description,
      offers: [
        { name: "Essential", price: "49.15", priceCurrency: "EUR", availability: "https://schema.org/InStock",
          priceSpecification: { price: "49.15", unitCode: "MON" } },
        { name: "Grow", price: "99.00" },
        { name: "Complete", price: "199.00", availability: "https://schema.org/OutOfStock" },
      ],
    });
  });
  it("omette le offerte quando la pagina non mostra i canoni", () => {
    const content = structuredClone(defaultSiteContent);
    for (const page of ["catalog", "comparison"] as const)
      expect(createLandingJsonLd(content, page)[1]).not.toHaveProperty("offers");
    content.sections.find(s => s.id === "pricing")!.visible = false;
    expect(createLandingJsonLd(content, "home")[1]).not.toHaveProperty("offers");
  });
});
