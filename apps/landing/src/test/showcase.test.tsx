import { afterEach, describe, it, expect, vi } from "vitest";
import { renderToString } from "react-dom/server";
import { createElement } from "react";
import { defaultSiteContent } from "@pizzaos/domain";
import { personalize, readVariantSeed, variantCookie } from "../features/showcase/attribution";
import { savings } from "../features/showcase/commercial";
import { CapacityScene } from "../features/showcase/capacity-scene";
import { Showcase } from "../features/showcase/showcase";
import {POLICY_LINKS} from "../features/home/policy-links";

afterEach(() => vi.unstubAllEnvs());

describe("landing pubblicata", () => {
  it("isola i cookie esperimento sullo stesso host senza leggere o sovrascrivere il Pilot", () => {
    const pilot = "649dd231-3589-4847-b619-66b56ba6f41e";
    const jar = new Map([["pizzaos-variant", { value: pilot }]]);
    vi.stubEnv("PIZZAOS_RELEASE_TARGET", "production");
    const seed = readVariantSeed(jar);
    expect(seed).not.toBe(pilot);
    const cookie = variantCookie(seed, "https:");
    expect(cookie).toBe("__Host-pizzaos-production-variant=" + seed + "; Path=/; SameSite=Lax; Secure");
    jar.set(cookie.split("=")[0], { value: seed });
    expect(readVariantSeed(jar)).toBe(seed);
    vi.stubEnv("PIZZAOS_RELEASE_TARGET", "pilot");
    expect(readVariantSeed(jar)).toBe(pilot);
    expect(variantCookie(pilot, "https:")).toBe("pizzaos-variant=" + pilot + "; Path=/; SameSite=Lax; Secure");
    expect(variantCookie(pilot, "http:")).toBe("pizzaos-variant=" + pilot + "; Path=/; SameSite=Lax");
  });

  it("sincronizza suggerimento, selezione e occupazione delle 20:45", () => {
    const frames = [0, 1, 2, 3, 4].map(step =>
      renderToString(<CapacityScene step={step} />).replace(/<!-- -->/g, ""));
    expect(frames[0]).not.toContain("Non disponibile");
    expect(frames[1]).toContain("30/30");
    expect(frames[1]).toContain("Non disponibile");
    expect(frames[1]).not.toContain("Consigliato");
    expect(frames[2]).toContain("Consigliato");
    expect(frames[2]).not.toContain("✓");
    expect(frames[3]).toContain("✓");
    expect(frames[3]).toContain("16/30");
    expect(frames[4]).toContain("18/30");
  });

  it.each([[true, true], [true, false], [false, true], [false, false]])(
    "storia %s e piattaforma %s indipendenti",
    (story, platform) => {
      const content = structuredClone(defaultSiteContent);
      content.capacityStoryVisible = story;
      content.sections.find(s => s.id === "capacity")!.visible = platform;
      const home = (catalog: boolean) => renderToString(
        <Showcase content={content} preview={false} catalog={catalog}
          origins={{ registration: "https://register.example", cms: "https://admin.example", admin: "https://admin.example", client: "https://client.example" }}
          seed="fixed" campaignQuery="" attribution={{ revision: 1, assignments: [] }} />);
      const html = home(false);
      expect(html.includes('id="capacity"')).toBe(story);
      expect(html.includes('id="soluzione-completa"')).toBe(platform);
      expect(home(true)).not.toContain('id="capacity"');
    },
  );
  it("mantiene la variante, applica il peso e rispetta grafica originale e visibilità", () => {
    const draft = structuredClone(defaultSiteContent);
    const exp = draft.experiments[0];
    const hero = draft.sections[0];
    expect(personalize(draft, "same")).toEqual(personalize(draft, "same"));
    exp.variants[0].weight = 0;
    exp.variants[1].weight = 100;
    hero.original = true;
    expect(personalize(draft, "fixed", true).assignments).toEqual([]);
    const second = personalize(draft, "fixed");
    expect(second.content.sections[0]).toMatchObject({
      title: exp.variants[1].title,
      subtitle: hero.subtitle,
      original: true,
    });
    expect(second.assignments).toEqual([
      { experiment: exp.id, variant: exp.variants[1].id },
    ]);
    hero.visible = false;
    expect(personalize(draft, "fixed").assignments).toEqual([]);
    hero.visible = true;
    exp.active = false;
    exp.winner = exp.variants[1].id;
    expect(personalize(draft, "fixed").content.sections[0].title).toBe(
      exp.variants[1].title,
    );
    expect(personalize(draft, "fixed").assignments).toEqual([]);
    exp.archived = true;
    expect(personalize(draft, "fixed").content.sections[0].title).toBe(
      hero.title,
    );
  });
  it("dà precedenza all’immagine CMS sulla composizione della hero", () => {
    const content = structuredClone(defaultSiteContent);
    const hero = content.sections.find((section) => section.id === "hero")!;
    hero.image = "/images/hero/pizza-margherita.png";
    const html = renderToString(
      <Showcase
        content={content}
        preview={false}
        catalog={false}
        origins={{ registration: "https://register.example", cms: "https://admin.example", admin: "https://admin.example", client: "https://client.example" }}
        seed="fixed"
        campaignQuery=""
        attribution={{ revision: 1, assignments: [] }}
      />,
    );
    expect(html).toContain(hero.image);
    expect(html).not.toContain("admin-dashboard.png");
    expect(html).not.toContain("phone-mockup.png");
    expect(html).not.toContain("delivery-card.png");
  });
  it("integra il pulsante CMS Catene tra introduzione e indicatori", () => {
    const content = structuredClone(defaultSiteContent);
    const chains = content.sections.find((section) => section.id === "chains")!;
    chains.cta = "Sei proprietario di una catena? Contattaci.";
    const html = renderToString(
      <Showcase
        content={content}
        preview={false}
        catalog={false}
        origins={{ registration: "https://register.example", cms: "https://admin.example", admin: "https://admin.example", client: "https://client.example" }}
        seed="fixed"
        campaignQuery=""
        attribution={{ revision: 1, assignments: [] }}
      />,
    );
    const section = html.split('id="gestione-catene"')[1].split("</section>")[0];
    const button = section.indexOf(chains.cta + "</button>");
    expect(button).toBeGreaterThan(section.indexOf("</p>"));
    expect(button).toBeLessThan(section.indexOf('aria-label="Indicatori gestione catene"'));
    expect(html.split(chains.cta)).toHaveLength(2);
  });
  it("mantiene l’anteprima mentre si digita un link", () => {
    const content = structuredClone(defaultSiteContent);
    Object.assign(content.sections.find((s) => s.id === "hero")!, { original: false, href: "https://" });
    const admin = "https://admin.example";
    expect(() => renderToString(
      <Showcase content={content} preview catalog={false}
        origins={{ registration: admin, cms: admin, admin, client: "https://client.example" }}
        seed="fixed" campaignQuery="" attribution={{ revision: 1, assignments: [] }} />,
    )).not.toThrow();
  });
  it("segue il catalogo pubblicato per le integrazioni, anche dopo una rimozione", () => {
    const content = structuredClone(defaultSiteContent);
    const render = () => renderToString(
      <Showcase content={content} preview={false} catalog={false}
        origins={{ registration: "https://register.example", cms: "https://cms.example",
          admin: "https://admin.example", client: "https://client.example" }}
        seed="fixed" campaignQuery="" attribution={{ revision: 1, assignments: [] }} />,
    );
    content.features.find(f => f.id === "f2")!.upcoming = false;
    expect(render()).toContain("<b>Deliveroo</b>");
    expect(render()).not.toContain("Deliveroo · In arrivo");
    content.features = content.features.filter(f => f.id !== "f2");
    expect(render()).not.toContain("Deliveroo");
    content.features.find(f => f.id === "f22")!.upcoming = true;
    expect(render()).toContain("Percorsi ottimizzati · In arrivo");
    expect(render()).not.toContain("Proposte di giri da confermare");
    content.features = content.features.filter(f => !["f6", "f21", "f22"].includes(f.id));
    expect(render()).not.toMatch(/Suggerimenti AI|Suggerimenti su promo e pricing|Percorsi ottimizzati|Monitoraggio interno degli ordini/);
    for (const section of content.sections)
      if (section.id === "pricing" || section.id === "catalog") section.visible = false;
    expect(render()).not.toMatch(/Stampa comande|Display di reparto|Trend di vendita ·/);
  });
  it("calcola gli extra solo sul trasferito senza nascondere le perdite", () => {
    expect(savings([100, 20, 25, 50, 99, 1, 1])).toBe(51);
    expect(savings([100, 20, 25, 0, 49, 1, 1])).toBe(-49);
  });
  it("mostra risparmio prima dei prezzi e non vende Complete", () => {
    const content = structuredClone(defaultSiteContent);
    content.sections.find((s) => s.id === "chains")!.visible = false;
    Object.assign(content.sections.find((s) => s.id === "hero")!, {
      original: false, href: "https://admin.example/path/../%72egistrazione/?plan=grow", cta: "",
    });
    content.contact.phone="+390123456789";
    content.contact.whatsapp="+399876543210";
    const html = renderToString(
      createElement(Showcase, {
        content,
        preview: false,
        catalog: false,
        origins: {
          registration: "https://register.example",
          cms: "https://cms.example",
          admin: "https://admin.example",
          client: "https://client.example",
        },
        seed: "fixed",
        campaignQuery: "?utm_source=roma",
        attribution: { revision: 1, assignments: [] },
      }),
    );
    expect(html).toContain('href="/funzionalita?utm_source=roma"');
    expect(html).toContain('href="/privacy"');
    expect(html).toContain(`href="${POLICY_LINKS.cookie.href}"`);
    expect(html).toContain('href="tel:+390123456789"');
    expect(html).toContain('href="https://wa.me/399876543210"');
    expect(html).toContain("Gestionale per pizzerie d’asporto e a domicilio");
    expect(html).toContain("Per pizzerie d’asporto");
    expect(html).not.toContain("Dedicato esclusivamente");
    expect(html).not.toMatch(/assegnati automaticamente|Assegnazione rider automatica|Forecasting domanda/);
    expect(html).toContain("Deliveroo · In arrivo");
    expect(html).toContain('id="savings"');
    expect(html.indexOf('id="savings"')).toBeLessThan(
      html.indexOf('id="pricing"'),
    );
    expect(html).not.toContain('id="gestione-catene"');
    expect(html).toContain("https://register.example/registrazione?plan=grow");
    expect(html).not.toContain("https://admin.example/");
    expect(html).toContain("%22cta%22%3A%22hero%22");
    expect(html).not.toContain("/registrazione?plan=complete");
    expect(html).toContain("Iscriviti alla lista d’attesa");
  });
});
