import { useState } from "react";
import type { SiteContent, SitePlan, SitePlanId } from "@pizzaos/domain";
import { Arrange, CreativeFields, hasLegacyGraphics, ImageField, Text, Toggle, update, type EditorProps } from "./fields";
import styles from "./site.module.css";

export function Sections({ draft: { sections, experiments, capacityStoryVisible }, edit, upload }: EditorProps) {
  return <>{sections.map((section, index) => <details key={section.id}>
    <summary>{index + 1}. {section.title || "Senza titolo"} <small>{!section.visible && (section.id !== "capacity" || !capacityStoryVisible) && "Nascosta"}</small></summary>
    <div className={styles.stack}>
      <div className={styles.row}>
        <Toggle label={section.id === "capacity" ? "Tutto ciò che ti serve, in un’unica piattaforma." : "Visibile"} value={section.visible} set={visible => edit({ sections: update(sections, index, { visible }) })} />
        <Arrange items={sections} index={index} set={sections => edit({ sections })} />
      </div>
      {section.id === "capacity" && <Toggle label="Più pizze, meno caos. Anche il sabato sera." value={capacityStoryVisible}
        set={capacityStoryVisible => edit({ capacityStoryVisible })} />}
      {experiments.some(e => !e.archived && (e.active || e.winner) && e.section === section.id) && <p>Un test A/B modifica questa sezione. Le varianti che usano gli stessi testi seguiranno le modifiche.</p>}
      <CreativeFields value={section} set={patch => edit({ sections: update(sections, index, patch) })} upload={upload}
        original={hasLegacyGraphics(section.id)} />
    </div>
  </details>)}</>;
}

export function Details({ draft: { seo, contact, faq }, edit, upload }: EditorProps) {
  const { socials } = contact;
  return <>
    <h2>SEO</h2>
    <Text label="Titolo della pagina" value={seo.title} set={title => edit({ seo: { ...seo, title } })} />
    <Text label="Descrizione" value={seo.description} long set={description => edit({ seo: { ...seo, description } })} />
    <ImageField value={seo.image} set={image => edit({ seo: { ...seo, image } })} upload={upload} />
    <h2>Contatti e social</h2>
    <div className={styles.grid}>
      <Text label="Email" value={contact.email} set={email => edit({ contact: { ...contact, email } })} />
      <Text label="Telefono" value={contact.phone} set={phone => edit({ contact: { ...contact, phone } })} />
      <Text label="WhatsApp" value={contact.whatsapp} set={whatsapp => edit({ contact: { ...contact, whatsapp } })} />
    </div>
    {socials.map((social, index) => <div key={index} className={styles.grid}>
      <Text label="Social" value={social.name} set={name => edit({ contact: { ...contact, socials: update(socials, index, { name }) } })} />
      <Text label="Link" value={social.url} set={url => edit({ contact: { ...contact, socials: update(socials, index, { url }) } })} />
      <Arrange items={socials} index={index} set={socials => edit({ contact: { ...contact, socials } })} remove />
    </div>)}
    <button onClick={() => edit({ contact: { ...contact, socials: [...socials, { name: "", url: "" }] } })}>Aggiungi social</button>
    <h2>FAQ</h2>
    {faq.map((item, index) => <details key={index}>
      <summary>{item.category} · {item.question || "Nuova domanda"}</summary>
      <div className={styles.stack}>
        <Text label="Categoria" value={item.category} set={category => edit({ faq: update(faq, index, { category }) })} />
        <Text label="Domanda" value={item.question} set={question => edit({ faq: update(faq, index, { question }) })} />
        <Text label="Risposta" value={item.answer} long set={answer => edit({ faq: update(faq, index, { answer }) })} />
        <Arrange items={faq} index={index} set={faq => edit({ faq })} remove />
      </div>
    </details>)}
    <button onClick={() => edit({ faq: [...faq, { category: "", question: "", answer: "" }] })}>Aggiungi domanda</button>
  </>;
}

function Plan({ plan, set }: {plan: SitePlan; set(patch: Partial<SitePlan>): void}) {
  return <div className={styles.stack}>
    <h3>{plan.name}</h3>
    <Text label="Nome" value={plan.name} set={name => set({ name })} />
    <Text label="Descrizione" long value={plan.description} set={description => set({ description })} />
    <label>Prezzo mensile (€)<input type="number" step="0.01" min="0" value={plan.priceCents / 100}
      onChange={e => set({ priceCents: Math.round(Number(e.target.value) * 100) })} /></label>
    <label>Disponibilità<select disabled value={plan.availability}
      onChange={e => set({ availability: e.target.value === "waitlist" ? "waitlist" : "trial" })}>
      <option value="trial">Prova gratuita</option><option value="waitlist">Lista d’attesa</option>
    </select></label>
    <label>Verifiche mensili<input type="number" min="0" value={plan.verifications} onChange={e => set({ verifications: Number(e.target.value) })} /></label>
    {(["photos", "emails"] as const).map(key => <label key={key}>{key === "photos" ? "Fotografie AI" : "Email"} al mese
      <input type="number" min="0" placeholder="Da definire" value={plan[key] ?? ""}
        onChange={e => set({ [key]: e.target.value ? Number(e.target.value) : null })} />
    </label>)}
  </div>;
}

export function Catalog({ draft: { plans, features, trialMonths }, edit }: { draft: SiteContent; edit: EditorProps["edit"] }) {
  const [query, search] = useState("");
  return <>
    <h2>Piani</h2>
    <label>Durata della prova (mesi)<input type="number" min="1" value={trialMonths} onChange={e => edit({ trialMonths: Number(e.target.value) })} /></label>
    <div className={styles.grid}>
      {plans.map((plan, index) => <Plan key={plan.id} plan={plan} set={patch => edit({ plans: update(plans, index, patch) })} />)}
    </div>
    <h2>Funzionalità</h2>
    <Text label="Cerca per nome o categoria" value={query} set={search} />
    {features.map((item, index) => (item.name + " " + item.category).toLowerCase().includes(query.toLowerCase()) && <details key={item.id}>
      <summary>{item.category} · {item.name} <small>{plans.find(p => p.id === item.plan)?.name} {item.upcoming && " · In arrivo"}</small></summary>
      <div className={styles.stack}>
        <div className={styles.grid}>
          <Text label="Nome" value={item.name} set={name => edit({ features: update(features, index, { name }) })} />
          <Text label="Categoria" value={item.category} set={category => edit({ features: update(features, index, { category }) })} />
        </div>
        <Text label="Descrizione" long value={item.description} set={description => edit({ features: update(features, index, { description }) })} />
        <div className={styles.row}>
          <label>Piano minimo<select value={item.plan} onChange={e => edit({ features: update(features, index, { plan: e.target.value as SitePlanId }) })}>
            {plans.map(plan => <option key={plan.id} value={plan.id}>{plan.name}</option>)}
          </select></label>
          <Toggle label="In arrivo" value={item.upcoming} set={upcoming => edit({ features: update(features, index, { upcoming }) })} />
          <Arrange items={features} index={index} set={features => edit({ features })} remove />
        </div>
      </div>
    </details>)}
    <button onClick={() => {
      search("");
      edit({ features: [...features, { id: crypto.randomUUID(), name: "", category: "", description: "", plan: "essential", upcoming: true }] });
    }}>Aggiungi funzionalità</button>
  </>;
}
