import { StoreLogo, type StoreIdentity } from "../../identity";
import { storeHeaderImagePath } from "@pizzaos/domain";
import styles from "./ordering-cover.module.css";

export function OrderingCover({ profileHref, profileLabel = "Apri profilo", profilePending = false, store }: { profileHref?: string; profileLabel?: string; profilePending?: boolean; store?: StoreIdentity }) {
  return <div className={styles.cover} style={store?.headerImageId ? { backgroundImage: `url("${storeHeaderImagePath(store.id, store.headerImageId)}")` } : undefined}>
    <div className={`${styles.brand} ${store?.logoBackgroundColor ? styles.customBackground : ""}`} style={{ backgroundColor: store?.logoBackgroundColor ?? undefined }}>
      <StoreLogo store={store} width={148} height={37} fit="cover" />
    </div>
    <div className={styles.actions}>
      {store && <a className={styles.profileLink} href={`/ordina/informazioni?sede=${encodeURIComponent(store.id)}`} aria-label="Informazioni sul locale" title="Informazioni sul locale">
        <svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="9" /><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 2-3 4" /><path d="M12 17h.01" />
        </svg>
      </a>}
    {profileHref && <a className={styles.profileLink} href={profilePending ? undefined : profileHref} role="link" aria-disabled={profilePending || undefined} aria-busy={profilePending || undefined} tabIndex={profilePending ? -1 : undefined} aria-label={profileLabel} title={profileLabel}>
      <svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="8" r="4" />
        <path d="M4 21v-2a8 8 0 0 1 16 0v2" />
      </svg>
    </a>}
    </div>
  </div>;
}
