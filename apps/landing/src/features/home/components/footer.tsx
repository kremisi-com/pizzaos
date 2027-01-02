import Image from "next/image";
import Link from "next/link";
import type { ReactElement } from "react";
import type { DemoRequestIntent } from "../demo-request-mail";
import { IUBENDA_EMBED_CLASS, POLICY_LINKS } from "../policy-links";
import styles from "./footer.module.css";

const NAV_COLUMNS = [
  {
    title: "Prodotto",
    links: [
      { label: "Soluzione completa", href: "#soluzione-completa" },
      { label: "Gestione ordini", href: "#gestione-ordini" },
      { label: "Analytics & AI", href: "#dati-crescita" },
      { label: "Gestione catene", href: "#gestione-catene" },
      { label: "Ecosistema", href: "#ecosistema" },
    ],
  },
  {
    title: "Differenziali",
    links: [
      { label: "Meno costi, più margine", href: "#prezzi" },
      { label: "Piani semplici", href: "#piani" },
      { label: "Prova gratuita", href: "#richiedi-demo" },
      { label: "Contattaci", href: "#faq" },
    ],
  },
] as const;

const DEMO_LINKS = ["App cliente", "Dashboard admin"] as const;

interface FooterProps {
  readonly topics?: { label: string; href: string }[];
  readonly target?: (hash: string) => string | undefined;
  readonly onRequestDemo: (intent?: DemoRequestIntent) => void;
  readonly showChainManagementLink?: boolean;
}

export function Footer({
  topics = [],
  onRequestDemo,
  showChainManagementLink = true,
  target = (hash) => hash,
}: FooterProps): ReactElement {
  const year = new Date().getFullYear();

  return (
    <footer className={styles.footer} role="contentinfo">
      <div className={styles.inner}>
        <div className={styles.top}>
          {/* Brand column */}
          <div className={styles.brand}>
            <Link href="/" className={styles.logo} aria-label="PizzaOS home">
              <Image
                className={styles.logoImage}
                src="/brand/logo-horizontal-white.svg"
                alt="PizzaOS"
                width={469}
                height={117}
              />
            </Link>
            <p className={styles.tagline}>
              Il software più elegante per pizzerie serie. Ordini, marketing,
              analytics e operazioni — in un unico sistema.
            </p>
          </div>

          {/* Link columns */}
          {NAV_COLUMNS.map((col) => (
            <div key={col.title} className={styles.col}>
              <span className={styles.colTitle}>{col.title}</span>
              {col.links
                .filter(
                  (link) =>
                    target(link.href) &&
                    (showChainManagementLink ||
                      link.href !== "#gestione-catene"),
                )
                .map((link) => (
                  <a
                    key={link.label}
                    href={target(link.href)}
                    className={styles.colLink}
                  >
                    {link.label}
                  </a>
                ))}
            </div>
          ))}

          <div className={styles.col}>
            <span className={styles.colTitle}>Demo</span>
            {DEMO_LINKS.map((label) => (
              <button
                key={label}
                className={styles.colLink}
                type="button"
                onClick={() => onRequestDemo()}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {topics.length > 0 && (
          <nav className={styles.topics} aria-label="Pagine Tematiche">
            <span className={styles.colTitle}>Pagine Tematiche</span>
            <div>
              {topics.map(topic => <a className={styles.colLink} key={topic.href} href={topic.href}>{topic.label}</a>)}
            </div>
          </nav>
        )}

        {/* Bottom bar */}
        <div className={styles.bottom}>
          <span className={styles.copyright}>
            © {year} PizzaOS. Tutti i diritti riservati.
          </span>
          <div className={styles.legalLinks} aria-label="Link legali">
            <a href="/privacy" className={styles.legalLink} title={POLICY_LINKS.privacy.title}>
              {POLICY_LINKS.privacy.label}
            </a>
            <a
              href={POLICY_LINKS.cookie.href}
              className={`${styles.legalLink} ${IUBENDA_EMBED_CLASS}`}
              title={POLICY_LINKS.cookie.title}
            >
              {POLICY_LINKS.cookie.label}
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}
