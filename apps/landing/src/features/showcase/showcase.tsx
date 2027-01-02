"use client";
import type {
  SiteAttribution,
  SiteContent,
  SiteKey,
  SitePlan,
  SiteSection,
  TopicId,
} from "@pizzaos/domain";
import Image from "next/image";
import { sandbox } from "./sandbox";

import { useEffect, useRef, useState } from "react";
import { record } from "./attribution";
import { Dialog, type Intent } from "./dialog";
import { Comparison, Catalog, Pricing, Questions } from "./commercial";
import { Conversations } from "./scenes";
import { Topic } from "./topic";
import { CapacitySection } from "./capacity-section";
import { Player } from "./player";
import { trackDemoAcquisition } from "../home/acquisition-analytics";
import "./showcase.css";
import support from "../home/components/faq-section.module.css";
import { FaqSection } from "../home/components/faq-section";
import { DemoRequestModal } from "../home/components/demo-request-modal";
import { createDemoSuccessLinks } from "../home/demo-links";
import { Footer } from "../home/components/footer";
import { MotionReveal } from "../home/components/motion-reveal";
import { catalogLabels } from "../home/catalog-labels";
import { HeroSection } from "../home/components/hero-section";
import { ChallengesSection } from "../home/components/challenges-section";
import { CompletePlatformSection } from "../home/components/complete-platform-section";
import { MarginComparisonSection } from "../home/components/margin-comparison-section";
import { AnalyticsGrowthSection } from "../home/components/analytics-growth-section";
import { IntelligentOrdersSection } from "../home/components/intelligent-orders-section";
import { ChainManagementSection } from "../home/components/chain-management-section";
import { EcosystemSection } from "../home/components/ecosystem-section";
type Props = {
  content: SiteContent;
  preview: boolean;
  catalog: boolean;
  comparison?: boolean;
  topicId?: TopicId;
  origins: { admin: string; client: string; registration: string; cms: string };
  attribution: SiteAttribution;
  seed: string;
  campaignQuery?: string;
};

export function Showcase({
  content,
  preview,
  catalog,
  comparison = false,
  topicId,
  origins,
  attribution,
  seed,
  campaignQuery = "",
}: Props) {
  const [draft, setDraft] = useState<SiteContent>();
  const [previewTopic, chooseTopic] = useState<string>();
  const [menu, toggle] = useState(false);
  const [features, expand] = useState(false);
  const [form, setForm] = useState<{
    intent: Intent | "access";
    attribution: SiteAttribution;
  }>();
  const counted = useRef(false);
  useEffect(() => {
    if (preview) {
      const receive = (e: MessageEvent) => {
        if (
          e.source === window.parent &&
          e.origin === origins.cms &&
          e.data?.type === "pizzaos:preview" &&
          Array.isArray(e.data.content?.sections) &&
          Array.isArray(e.data.content.pages)
        ) {
          setDraft(e.data.content);
          chooseTopic(e.data.topic);
        }
      };
      window.addEventListener("message", receive);
      window.parent.postMessage({ type: "pizzaos:ready" }, origins.cms);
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
  }, [preview, origins.cms, attribution, seed, catalog]);

  const data = draft ?? content;
  const { contact, plans } = data;
  const labels = catalogLabels(data);
  const sections = data.sections.filter((s) => s.visible);
  const has = (id: SiteKey) => sections.some((s) => s.id === id);
  const whats = contact.whatsapp.replace(/\D/g, "");
  const topic = data.pages.find(p => p.id === (draft ? previewTopic : topicId) && (p.visible || preview));
  const home = catalog || comparison || topic ? "/" + campaignQuery : "";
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
  function open(intent: Intent | "access", cta: string) {
    if (preview || form) return;
    const context = click(cta, intent === "waitlist" ? "complete" : undefined);
    if (intent === "access" && origins.client === sandbox.client) {
      window.location.assign(sandbox.client);
      return;
    }
    if (intent === "demo" || intent === "access")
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
        href={origins.registration + "/registrazione?" + query}
        onClick={() => click(cta, plan.id)}
      >
        {label}
      </a>
    );
  }
  function action(s: SiteSection) {
    const label =
      s.cta ||
      (s.id === "chains"
        ? "Contattaci"
        : s.id === "catalog"
          ? "Esplora tutte le funzionalità"
          : trial);
    if (s.href && URL.canParse(s.href, origins.registration)) {
      const url = new URL(s.href, origins.registration);
      const path = url.pathname.replace(/%([a-f0-9]{2})/gi, (_, hex: string) =>
        String.fromCharCode(parseInt(hex, 16)),
      );
      if (/^\/+registrazione\/*$/i.test(path)) {
        const plan = plans.find((item) => item.id === url.searchParams.get("plan"));
        return subscribe(plan ?? first, s.id, label);
      }
    }
    if (s.href || s.id === "catalog")
      return (
        <a
          className="action"
          href={s.href || catalogHref}
          onClick={() => click(s.id)}
        >
          {label}
        </a>
      );
    if (s.id === "chains")
      return (
        <button className="action" onClick={() => open("chains", s.id)}>
          {label}
        </button>
      );
    if (s.id === "hero" || s.cta) return subscribe(first, s.id, label);
  }
  function render(s: SiteSection) {
    const { id, title, subtitle } = s;
    const hero = id === "hero";
    if (hero && s.original)
      return <HeroSection onRequestDemo={() => open("access", id)} />;
    const Scene = id === "ai" ? Conversations : undefined;
    const Content = id === "ai" ? MotionReveal : "div";
    const Heading = hero || catalog ? "h1" : "h2";
    const accent = hero ? title.indexOf(". ") : -1;
    return (
      <section
        id={id}
        key={id}
        className={"story " + (hero || Scene ? "scene " : "") + id}
      >
        <Content className="limit">
          <div className="intro">
            {hero && <span className="tag">Gestionale per pizzerie d’asporto e a domicilio</span>}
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
            {hero && (
              <>
                <div className="actions">
                  {action(s)}
                  <button
                    className="second"
                    onClick={() => open("access", "hero-demo")}
                  >
                    {demo} ↗
                  </button>
                </div>
                <small>
                  {data.trialMonths} mesi gratis · Nessuna carta richiesta
                </small>
              </>
            )}
            {!hero && id !== "catalog" && action(s)}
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
            Scene && <Player Scene={Scene} />
          )}
          {id === "pricing" && (
            <>
              <Pricing
                plans={plans}
                features={data.features}
                action={(p) => subscribe(p, "pricing")}
              />
              <a
                className="action"
                href={"/confronta-piani" + campaignQuery}
                onClick={() => click("pricing")}
              >
                Confronta tutti i piani
              </a>
            </>
          )}
          {id === "catalog" && (
            <Catalog full plans={plans} features={data.features} />
          )}
        </Content>
      </section>
    );
  }
  const section = (id: SiteKey) => sections.find((s) => s.id === id);
  const links: Record<string, SiteKey> = {
    "#soluzione-completa": "capacity",
    "#gestione-ordini": "operations",
    "#dati-crescita": "analytics",
    "#gestione-catene": "chains",
    "#ecosistema": "catalog",
    "#prezzi": "savings",
    "#piani": "pricing",
    "#richiedi-demo": "pricing",
    "#faq": has("contact") ? "contact" : "faq",
  };
  function target(hash: string) {
    const key = links[hash];
    if (!key || !has(key)) return;
    return (
      home +
      (hash === "#richiedi-demo"
        ? "#piani"
        : hash === "#faq" && has("contact")
          ? "#contact"
          : hash)
    );
  }
  const faq = section("faq");
  const contactSection = section("contact");
  const chains = section("chains");
  const catalogSection = section("catalog");
  function story(id: SiteKey) {
    const item = section(id);
    return item && <div className="showcase">{render(item)}</div>;
  }
  const featureLinks = [
    ["#soluzione-completa", "Soluzione completa"],
    ["#gestione-ordini", "Gestione ordini"],
    ["#dati-crescita", "Analytics & AI"],
    ["#ecosistema", "Ecosistema"],
  ].filter(([hash]) => target(hash));
  function closeMenu() {
    toggle(false);
    expand(false);
  }
  return (
    <div
      onClickCapture={(e) => {
        if (
          e.target instanceof Element &&
          (!e.target.closest("header") || e.target.closest("a,.second"))
        )
          closeMenu();
        if (!preview || !(e.target instanceof Element)) return;
        const link = e.target.closest("a");
        if (link && !link.getAttribute("href")?.startsWith("#")) {
          e.preventDefault();
          e.stopPropagation();
        }
      }}
    >
      <div inert={form?.intent === "access"}>
        <div className="showcase navigation">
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
                {featureLinks.length > 0 && (
                  <button
                    className="featureToggle"
                    aria-expanded={features}
                    onClick={() => expand(!features)}
                  >
                    <svg
                      aria-hidden="true"
                      width="14"
                      height="14"
                      viewBox="0 0 16 16"
                      fill="none"
                    >
                      <path
                        d="m6 3.5 4.5 4.5L6 12.5"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                    Funzionalità
                  </button>
                )}
                {features && (
                  <div className="dropdown">
                    {featureLinks.map(([hash, label]) => (
                      <a key={hash} href={target(hash)}>
                        {label}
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
                {has("chains") && (
                  <a href={home + "#gestione-catene"}>Catene</a>
                )}
                {has("faq") && <a href={home + "#faq"}>FAQ</a>}
                {contactSection && <a href={home + "#contact"}>Contatti</a>}
              </nav>
              <div className="navActions">
                <button
                  className="second"
                  onClick={() => open("access", "nav-demo")}
                >
                  {demo}
                </button>
                {subscribe(first, "nav")}
              </div>
            </div>
          </header>
        </div>
        <main id="main-content">
          {topic ? (
            <Topic topic={topic} pages={data.pages} query={campaignQuery} demo={() => open("access", "topic-" + topic.id)} />
          ) : comparison ? (
            <div className="showcase">
              <section className="story">
                <div className="limit">
                  <div className="intro">
                    <h1>Confronta tutti i piani</h1>
                    <a className="second" href={home + "#piani"}>
                      Prezzi
                    </a>
                  </div>
                  <Comparison features={data.features} plans={plans} />
                </div>
              </section>
            </div>
          ) : catalog ? (
            story("catalog")
          ) : (
            <>
              {story("hero")}
              {story("ai")}
              {has("before") && (
                <MotionReveal delay={40} stagger>
                  <ChallengesSection />
                </MotionReveal>
              )}
              {data.capacityStoryVisible && (
                <MotionReveal delay={50}>
                  <CapacitySection />
                </MotionReveal>
              )}
              {has("capacity") && (
                <MotionReveal delay={60} stagger>
                  <CompletePlatformSection labels={labels} />
                </MotionReveal>
              )}
              {has("savings") && (
                <div id="savings">
                  <MotionReveal delay={60} stagger variant="fade-scale">
                    <MarginComparisonSection />
                  </MotionReveal>
                </div>
              )}
              {has("analytics") && (
                <MotionReveal delay={60} stagger>
                  <AnalyticsGrowthSection
                    labels={labels}
                    onRequestDemo={() => open("access", "analytics")}
                  />
                </MotionReveal>
              )}
              {has("operations") && (
                <MotionReveal delay={60} stagger>
                  <IntelligentOrdersSection labels={labels} showCatalog={!!catalogSection} />
                </MotionReveal>
              )}
              {chains && (
                <MotionReveal delay={60} stagger>
                  <ChainManagementSection
                    action={<div className="showcase">{action(chains)}</div>}
                  />
                </MotionReveal>
              )}
              {has("pricing") && (
                <div id="piani">
                  <MotionReveal delay={60} stagger>
                    {story("pricing")}
                  </MotionReveal>
                </div>
              )}
              {catalogSection && (
                <div id="catalog">
                  <MotionReveal delay={60} stagger>
                    <EcosystemSection />
                    <div className="showcase">
                      <div className="actions">{action(catalogSection)}</div>
                    </div>
                  </MotionReveal>
                </div>
              )}
              {(faq || contactSection) && (
                <MotionReveal delay={60} stagger>
                  <div id="faq">
                    <div>
                      {faq && (
                        <>
                          <h2 className={support.title}>{faq.title}</h2>
                          <p className={support.subtitle}>{faq.subtitle}</p>
                          <div className="showcase">
                            <Questions faq={data.faq} />
                          </div>
                        </>
                      )}
                      {contactSection && (
                        <FaqSection
                          contact={contact}
                          attribution={{ ...attribution, cta: "contact" }}
                          preview={preview}
                          extra={
                            <div className="showcase">
                              <div className="actions">
                                <button
                                  className="second"
                                  onClick={() => open("demo", "personalized")}
                                >
                                  Dimostrazione personalizzata
                                </button>
                              </div>
                            </div>
                          }
                        />
                      )}
                    </div>
                  </div>
                </MotionReveal>
              )}
            </>
          )}
        </main>
        <Footer
          topics={data.pages.filter(p => p.visible).map(p => ({ label: p.title, href: "/" + p.slug + campaignQuery }))}
          target={target}
          onRequestDemo={() => open("access", "footer")}
        />
        <div className="showcase">
          {whats && contactSection && (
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
        </div>
      </div>
      {form?.intent === "access" && (
        <DemoRequestModal
          isOpen
          attribution={form.attribution}
          demoLinks={createDemoSuccessLinks({
            clientHref: origins.client,
            adminHref: origins.admin,
          })}
          onClose={() => setForm(undefined)}
        />
      )}
      <div className="showcase">
        {form && form.intent !== "access" && (
          <Dialog
            intent={form.intent}
            attribution={form.attribution}
            close={() => setForm(undefined)}
          />
        )}
      </div>
    </div>
  );
}
