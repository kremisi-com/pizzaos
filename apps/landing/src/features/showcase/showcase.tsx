"use client";
import type {
  SiteAttribution,
  SiteContent,
  SiteKey,
  SitePlan,
  SiteSection,
} from "@pizzaos/domain";
import Image from "next/image";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { record } from "./attribution";
import { Dialog, type Intent } from "./dialog";
import { Calculator, Catalog, Pricing, Questions } from "./commercial";
import { scenes } from "./scenes";
import { Player } from "./player";
import { POLICY_LINKS, IUBENDA_EMBED_CLASS } from "../home/policy-links";
import { trackDemoAcquisition } from "../home/acquisition-analytics";
import "./showcase.css";

const LegacyHero = dynamic(() =>
  import("../home/components/hero-section").then((m) => m.HeroSection),
);
const LegacyBefore = dynamic(() =>
  import("../home/components/challenges-section").then(
    (m) => m.ChallengesSection,
  ),
);
const LegacyOperations = dynamic(() =>
  import("../home/components/intelligent-orders-section").then(
    (m) => m.IntelligentOrdersSection,
  ),
);
const LegacyAnalytics = dynamic(() =>
  import("../home/components/analytics-growth-section").then(
    (m) => m.AnalyticsGrowthSection,
  ),
);
const LegacyCatalog = dynamic(() =>
  import("../home/components/ecosystem-section").then(
    (m) => m.EcosystemSection,
  ),
);

type Props = {
  content: SiteContent;
  preview: boolean;
  catalog: boolean;
  origins: { admin: string; client: string };
  attribution: SiteAttribution;
  seed: string;
  campaignQuery?: string;
};

export function Showcase({
  content,
  preview,
  catalog,
  origins,
  attribution,
  seed,
  campaignQuery = "",
}: Props) {
  const [draft, setDraft] = useState<SiteContent>();
  const [menu, toggle] = useState(false);
  const [features, expand] = useState(false);
  const [form, setForm] = useState<{
    intent: Intent;
    attribution: SiteAttribution;
  }>();
  const counted = useRef(false);
  useEffect(() => {
    if (preview) {
      const receive = (e: MessageEvent) => {
        if (
          e.source === window.parent &&
          e.origin === origins.admin &&
          e.data?.type === "pizzaos:preview" &&
          Array.isArray(e.data.content?.sections)
        )
          setDraft(e.data.content);
      };
      window.addEventListener("message", receive);
      window.parent.postMessage({ type: "pizzaos:ready" }, origins.admin);
      return () => window.removeEventListener("message", receive);
    }
    if (!counted.current && attribution.assignments.length) {
      counted.current = true;
      document.cookie =
        "pizzaos-variant=" +
        seed +
        "; Path=/; SameSite=Lax" +
        (location.protocol === "https:" ? "; Secure" : "");
      record("view", attribution);
    }
  }, [preview, origins.admin, attribution, seed, catalog]);

  const data = draft ?? content;
  const { contact, plans } = data;
  const sections = data.sections.filter((s) => s.visible);
  const has = (id: SiteKey) => sections.some((s) => s.id === id);
  const whats = contact.whatsapp.replace(/\D/g, "");
  const home = catalog ? "/" + campaignQuery : "";
  const catalogHref = "/funzionalita" + campaignQuery;
  const trial = "Prova gratis";
  const wait = "Iscriviti alla lista d’attesa";
  const demo = "Apri la demo";
  const first = plans.find((p) => p.id === "essential")!;
  function click(cta: string, plan?: SitePlan["id"]) {
    const context = { ...attribution, cta, plan };
    if (!preview) record("click", context);
    return context;
  }
  function open(intent: Intent, cta: string) {
    if (preview) return;
    const context = click(cta, intent === "waitlist" ? "complete" : undefined);
    if (intent === "demo")
      trackDemoAcquisition("demo_form_open", "demo-access");
    setForm({ intent, attribution: context });
  }
  function subscribe(plan: SitePlan, cta: string, label = trial) {
    if (plan.availability === "waitlist")
      return (
        <button className="action" onClick={() => open("waitlist", cta)}>
          {wait}
        </button>
      );
    const query = new URLSearchParams({
      plan: plan.id,
      site: JSON.stringify({ ...attribution, cta, plan: plan.id }),
    });
    return (
      <a
        className="action"
        href={origins.admin + "/registrazione?" + query}
        onClick={() => click(cta, plan.id)}
      >
        {label}
      </a>
    );
  }
  function action(s: SiteSection) {
    const label =
      s.cta ||
      (
        {
          chains: "Contattaci",
          fiscal: wait,
          catalog: "Esplora tutte le funzionalità",
        } as Partial<Record<SiteKey, string>>
      )[s.id] ||
      trial;
    if (s.href)
      return (
        <a className="action" href={s.href} onClick={() => click(s.id)}>
          {label}
        </a>
      );
    if (s.id === "chains" || s.id === "fiscal")
      return (
        <button
          className="action"
          onClick={() => open(s.id === "fiscal" ? "waitlist" : "chains", s.id)}
        >
          {label}
        </button>
      );
    if (s.id === "catalog")
      return (
        !catalog && (
          <a className="action" href={catalogHref} onClick={() => click(s.id)}>
            {label}
          </a>
        )
      );
    if (s.id === "hero" || s.id === "final" || s.cta)
      return subscribe(first, s.id, label);
  }
  const channels = (
    <>
      {contact.phone && (
        <a href={"tel:" + contact.phone} onClick={() => click("phone")}>
          {contact.phone}
        </a>
      )}
      <a href={"mailto:" + contact.email} onClick={() => click("email")}>
        {contact.email}
      </a>
      {whats && (
        <a href={"https://wa.me/" + whats} onClick={() => click("whatsapp")}>
          WhatsApp
        </a>
      )}
      {contact.socials.map(({ name, url }) => (
        <a key={name} href={url}>
          {name}
        </a>
      ))}
    </>
  );

  function render(s: SiteSection) {
    const { id, title, subtitle } = s;
    if (s.original && !catalog) {
      const onRequestDemo = () => open("free", id);
      const old = {
        hero: <LegacyHero onRequestDemo={onRequestDemo} />,
        before: <LegacyBefore />,
        operations: <LegacyOperations />,
        analytics: <LegacyAnalytics onRequestDemo={onRequestDemo} />,
        catalog: <LegacyCatalog catalog={data.features} />,
      };
      if (id in old)
        return (
          <div id={id} key={id}>
            {old[id as keyof typeof old]}
            {id === "catalog" && <div className="actions">{action(s)}</div>}
          </div>
        );
    }
    const hero = id === "hero";
    const Scene = id in scenes ? scenes[id as keyof typeof scenes] : undefined;
    const Heading = hero || catalog ? "h1" : "h2";
    const accent = hero ? title.indexOf(". ") : -1;
    return (
      <section
        id={id}
        key={id}
        className={"story " + (hero || Scene ? "scene " : "") + id}
      >
        <div className="limit">
          <div className="intro">
            {hero && <span className="tag">Gestionale per pizzerie</span>}
            {id === "ai" && <span className="tag">Grow</span>}
            <Heading>
              {accent < 0 ? (
                title
              ) : (
                <>
                  {title.slice(0, accent + 1)}{" "}
                  <em>{title.slice(accent + 2)}</em>
                </>
              )}
            </Heading>
            <p>{subtitle}</p>
            {(hero || id === "final") && (
              <div className="actions">
                {action(s)}
                <button
                  className="second"
                  onClick={() => open("free", id + "-demo")}
                >
                  {demo} ↗
                </button>
              </div>
            )}
            {hero && (
              <small>
                {data.trialMonths} mesi gratis · Nessuna carta richiesta
              </small>
            )}
            {id === "final" && (
              <div className="benefits">
                <span>✓ {data.trialMonths} mesi gratis</span>
                <span>✓ Nessuna carta</span>
                <span>✓ Ordini illimitati</span>
                <span>✓ Zero commissioni PizzaOS</span>
              </div>
            )}
            {id === "contact" && (
              <>
                <div className="actions">
                  <button
                    className="action"
                    onClick={() => open("contact", id)}
                  >
                    Contattaci
                  </button>
                  <button
                    className="second"
                    onClick={() => open("demo", "personalized")}
                  >
                    Dimostrazione personalizzata
                  </button>
                </div>
                <div className="channels">{channels}</div>
              </>
            )}
            {!hero && id !== "final" && id !== "catalog" && action(s)}
          </div>
          {s.image ? (
            <Image
              className="creative"
              unoptimized
              src={s.image}
              width={1100}
              height={780}
              alt={title}
            />
          ) : hero ? (
            <div className="hero-visual" aria-hidden="true">
              <Image
                className="dashboard"
                src="/images/hero/admin-dashboard.png"
                alt=""
                width={1448}
                height={1086}
                sizes="(max-width: 820px) 80vw, 550px"
                priority
              />
              <Image
                className="handset"
                src="/images/hero/phone-mockup.png"
                alt=""
                width={941}
                height={1672}
                sizes="(max-width: 820px) 36vw, 240px"
                priority
              />
              <Image
                className="delivery-card"
                src="/images/hero/delivery-card.png"
                alt=""
                width={1086}
                height={1448}
                sizes="(max-width: 820px) 32vw, 210px"
                priority
              />
            </div>
          ) : (
            Scene && <Player Scene={Scene} steps={id === "fiscal" ? 2 : 3} />
          )}
          {id === "savings" && <Calculator plans={plans} />}
          {id === "pricing" && (
            <Pricing
              plans={plans}
              features={data.features}
              action={(p) => subscribe(p, "pricing")}
            />
          )}
          {id === "catalog" && (
            <>
              <Catalog full={catalog} plans={plans} features={data.features} />
              {action(s)}
            </>
          )}
          {id === "faq" && <Questions faq={data.faq} />}
        </div>
      </section>
    );
  }
  function closeMenu() {
    toggle(false);
    expand(false);
  }
  return (
    <div
      className="showcase"
      onClickCapture={(e) => {
        if (!(e.target instanceof Element)) return;
        if (
          preview &&
          e.target.closest("a") &&
          !e.target.closest("a")?.getAttribute("href")?.startsWith("#")
        )
          e.preventDefault();
        if (e.target.closest("a,.second") || !e.target.closest("header"))
          closeMenu();
      }}
    >
      <header
        onKeyDown={(e) => {
          if (e.key === "Escape") closeMenu();
        }}
      >
        <div className="limit">
          <a
            aria-label="PizzaOS – torna alla home"
            href={home || "#main-content"}
          >
            <Image
              src="/brand/logo-horizontal-color.svg"
              width={143}
              height={40}
              alt="PizzaOS"
              priority
            />
          </a>
          <button
            className="hamburger"
            aria-expanded={menu}
            onClick={() => toggle(!menu)}
          >
            Menu {menu ? "×" : "☰"}
          </button>
          <nav aria-label="Principale" className={menu ? "expanded" : ""}>
            <button aria-expanded={features} onClick={() => expand(!features)}>
              Funzionalità ⌄
            </button>
            {features && (
              <div className="dropdown">
                {sections
                  .filter((s) => s.id in scenes)
                  .map((s) => (
                    <a key={s.id} href={home + "#" + s.id}>
                      {s.title}
                    </a>
                  ))}
                {has("catalog") && (
                  <a href={catalogHref}>Tutte le funzionalità →</a>
                )}
              </div>
            )}
            {has("ai") && (
              <a href={home + "#ai"} className="aiLink">
                ✦ AI
              </a>
            )}
            {has("pricing") && <a href={home + "#pricing"}>Prezzi</a>}
            {has("chains") && <a href={home + "#chains"}>Catene</a>}
            {has("faq") && <a href={home + "#faq"}>FAQ</a>}
            <a href={origins.admin + "/accesso"}>Accedi</a>
            <button className="second" onClick={() => open("free", "nav-demo")}>
              {demo}
            </button>
          </nav>
          {subscribe(first, "nav")}
        </div>
      </header>
      <main id="main-content">
        {catalog
          ? sections.filter((s) => s.id === "catalog").map(render)
          : sections.map(render)}
      </main>
      <footer>
        <div className="limit">
          <div>
            <Image
              src="/brand/logo-horizontal-white.svg"
              alt="PizzaOS"
              width={150}
              height={40}
            />
            <a href="https://kremisi.com">© Kremisi</a>
          </div>
          <div>
            <b>Prodotto</b>
            {has("pricing") && <a href={home + "#pricing"}>Prezzi</a>}
            {has("chains") && <a href={home + "#chains"}>Catene</a>}
            <button onClick={() => open("free", "footer")}>{demo}</button>
          </div>
          <div>
            <b>Funzionalità</b>
            {sections
              .filter((s) => s.id in scenes)
              .slice(0, 4)
              .map((s) => (
                <a key={s.id} href={home + "#" + s.id}>
                  {s.title}
                </a>
              ))}
            {has("catalog") && <a href={catalogHref}>Catalogo</a>}
          </div>
          <div>
            <b>Risorse</b>
            {has("faq") && <a href={home + "#faq"}>FAQ</a>}
            {Object.values(POLICY_LINKS).map((link) => (
              <a
                key={link.href}
                className={IUBENDA_EMBED_CLASS}
                href={link.href}
              >
                {link.label}
              </a>
            ))}
          </div>
          <div>
            <b>Contatti</b>
            {channels}
          </div>
        </div>
      </footer>
      {whats && (
        <a
          className="float"
          href={"https://wa.me/" + whats}
          aria-label="Contattaci su WhatsApp"
          onClick={() => click("whatsapp-floating")}
        >
          <svg
            width="26"
            height="26"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M4 17a10 10 0 1 1 4 4l-6 1z" />
            <path d="M8 8q0 7 8 8m-8-8 2 2m4 4 2 2" />
          </svg>
        </a>
      )}
      {form && <Dialog {...form} close={() => setForm(undefined)} />}
    </div>
  );
}
