"use client";

import type { IndividualStore, StoreOpeningDay } from "@pizzaos/domain";
import type { ReactNode } from "react";
import { StoreLogo } from "../identity";
import styles from "./store-information.module.css";

type IconName = "pin" | "clock" | "phone" | "globe" | "mail" | "delivery" | "payment" | "arrow";
function Icon({ name }: { name: IconName }) {
  const paths: Record<IconName, ReactNode> = {
    pin: <><path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></>,
    clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
    phone: <path d="m7 3 3 5-3 2a15 15 0 0 0 7 7l2-3 5 3-1 4C10 23 1 14 3 4Z" />,
    globe: <><circle cx="12" cy="12" r="9" /><ellipse cx="12" cy="12" rx="4" ry="9" /><path d="M3 12h18M5 7h14M5 17h14" /></>,
    mail: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 6 9 7 9-7" /></>,
    delivery: <><path d="M3 6h11v11H3ZM14 10h4l3 4v3h-7" /><circle cx="7" cy="18" r="2" /><circle cx="18" cy="18" r="2" /></>,
    payment: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 10h18M7 15h3" /></>,
    arrow: <path d="m9 5 7 7-7 7" />
  };
  return <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}

function publicUrl(value?: string) {
  if (!value?.trim()) return undefined;
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password ? url.href : undefined;
  } catch { return undefined; }
}

const weekdays = ["Lunedì", "Martedì", "Mercoledì", "Giovedì", "Venerdì", "Sabato", "Domenica"];
function hours(day: StoreOpeningDay) {
  const windows: StoreOpeningDay["windows"] = [];
  for (const window of [...day.windows].sort((a, b) => a.startMinute - b.startMinute)) {
    const last = windows.at(-1);
    if (last && last.endMinute === window.startMinute) last.endMinute = window.endMinute;
    else windows.push({ ...window });
  }
  const time = (minute: number) => `${Math.floor(minute / 60).toString().padStart(2, "0")}:${(minute % 60).toString().padStart(2, "0")}`;
  return windows.map(window => `${time(window.startMinute)} - ${time(window.endMinute)}`).join(" · ") || "Chiuso";
}

function Row({ icon, children }: { icon: IconName; children: ReactNode }) {
  return <div className={styles.row}><Icon name={icon} /><div>{children}</div></div>;
}

export function StoreInformationScreen({ store }: { store: IndividualStore }) {
  const information = store.publicInformation;
  const website = publicUrl(information?.websiteUrl);
  const facebook = publicUrl(information?.facebookUrl);
  const instagram = publicUrl(information?.instagramUrl);
  const position = `${store.latitude},${store.longitude}`;
  const hasPosition = Number.isFinite(store.latitude) && Number.isFinite(store.longitude);
  const directions = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(position)}`;
  const telephone = store.contactPhone?.replace(/[^\d+]/g, "");
  return <main className={styles.page}>
    <a className={styles.back} href="/ordina#il-menu"><span aria-hidden="true">←</span> Torna al menu</a>
    <header className={styles.header}>
      <span className={styles.eyebrow}>Informazioni sul locale</span>
      <div className={styles.identity}>
        <div className={styles.logo} style={{ backgroundColor: store.logoBackgroundColor ?? undefined }}><StoreLogo store={store} width={112} height={36} fit="cover" /></div>
        <h1>{store.name}</h1>
      </div>
      {information?.notice?.trim() && <p className={styles.notice}>{information.notice}</p>}
      {!store.acceptingOrders && <p className={styles.closed}>Gli ordini online sono momentaneamente sospesi.</p>}
      <nav className={styles.actions} aria-label="Contatti e collegamenti del locale">
        <a className={styles.primary} href="/ordina#il-menu">Ordina <Icon name="arrow" /></a>
        {telephone && <a href={`tel:${telephone}`}><Icon name="phone" />Chiama</a>}
        {hasPosition && <a href={directions} target="_blank" rel="noopener noreferrer"><Icon name="pin" />Indicazioni</a>}
        {facebook && <a href={facebook} target="_blank" rel="noopener noreferrer">Facebook <span aria-hidden="true">↗</span></a>}
        {instagram && <a href={instagram} target="_blank" rel="noopener noreferrer">Instagram <span aria-hidden="true">↗</span></a>}
      </nav>
    </header>
    <section className={styles.details} aria-label="Informazioni del locale">
      {hasPosition && <div className={styles.map}><iframe title="Mappa del locale" loading="lazy" referrerPolicy="no-referrer-when-downgrade"
        src={`https://maps.google.com/maps?q=${encodeURIComponent(position)}&z=16&output=embed`} allowFullScreen />
      </div>}
      {store.address?.trim() && <Row icon="pin"><a href={directions} target="_blank" rel="noopener noreferrer">{store.address}</a></Row>}
      {store.openingHours && <Row icon="clock"><h2>Orari di apertura / consegna</h2>
        <dl className={styles.hours}>{[...store.openingHours].sort((a, b) => a.weekday - b.weekday).map(day => <div key={day.weekday}>
          <dt>{weekdays[day.weekday - 1]}</dt><dd>{hours(day)}</dd>
        </div>)}</dl>
        {store.timeZone && <p className={styles.timezone}>Orari del locale · {store.timeZone}</p>}
      </Row>}
      {information?.allergenNotice?.trim() && <details className={styles.allergens}><summary><span aria-hidden="true">ⓘ</span> Allergeni</summary><p>{information.allergenNotice}</p></details>}
      {website && <Row icon="globe"><a href={website} aria-label={`Sito web: ${information?.websiteUrl}`} target="_blank" rel="noopener noreferrer">{information?.websiteUrl}</a></Row>}
      {store.contactEmail?.trim() && <Row icon="mail"><a href={`mailto:${store.contactEmail}`}>{store.contactEmail}</a></Row>}
      {store.contactPhone?.trim() && telephone && <Row icon="phone"><a href={`tel:${telephone}`}>{store.contactPhone}</a></Row>}
      {information?.services?.trim() && <Row icon="delivery"><h2>Servizi disponibili</h2><p>{information.services}</p></Row>}
      {information?.paymentMethods?.trim() && <Row icon="payment"><h2>Metodi di pagamento</h2><p>{information.paymentMethods}</p></Row>}
    </section>
  </main>;
}
