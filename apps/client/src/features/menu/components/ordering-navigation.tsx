import type { IndividualStore } from "@pizzaos/domain";
import Link from "next/link";
import styles from "./ordering-navigation.module.css";

/** Common menu entry presentation; the composition supplies the active group's destination. */
export function OrderingMenuHeader({ store, hasStores = true, showActions = true, groupHref = "/ordina/gruppo" }: {
  store: IndividualStore | null; hasStores?: boolean; showActions?: boolean; groupHref?: string;
}) {
  return <><header className={styles.header}>
    <div><h1>La tua prossima pizza.</h1>{store && <p>{store.name} · {store.acceptingOrders ? "Ordini aperti" : "Ordini sospesi"}</p>}</div>
  </header>
    {showActions && <nav className={styles.heroActions} aria-label="Inizia a ordinare">
      {hasStores && <a className={styles.menuLink} href="#il-menu">Sfoglia il menu</a>}
      <Link className={styles.groupLink} href={groupHref}>Ordine di gruppo</Link>
    </nav>}
  </>;
}

/** Cart entry stays above bottom navigation and counts the caller's own products. */
export function MenuCartEntry({ count }: { count: number }) {
  return count > 0 ? <div className={styles.cartEntry}><Link href="/ordina/carrello">Carrello · {count} {count === 1 ? "articolo" : "articoli"}</Link></div> : null;
}
