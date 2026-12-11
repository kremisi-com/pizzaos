import Image from "next/image";
import { storePromotionImagePath, type StoreClientPalette, type StorePromotionContent } from "@pizzaos/domain";
import { getClientThemeStyleVariables } from "@pizzaos/brand";
import type { CSSProperties } from "react";
import styles from "./store-promotions.module.css";

export function PromotionPreview({ storeId, storeName, palette, value, detail, setDetail }: { storeId: string; storeName: string; palette?: StoreClientPalette | null; value: StorePromotionContent; detail: boolean; setDetail(value: boolean): void }) {
  const picture = value.imageId ? <Image src={storePromotionImagePath(storeId, value.imageId)} alt="" fill unoptimized sizes="400px" style={{ objectFit: "cover", objectPosition: `${value.imagePosition.x * 100}% ${value.imagePosition.y * 100}%` }} /> : null;
  return <aside className={styles.preview} aria-label="Anteprima mobile"><div className={styles.header}><h3>Anteprima mobile</h3><div className={styles.tabs} role="group" aria-label="Tipo di anteprima">
    <button type="button" aria-pressed={!detail} onClick={() => setDetail(false)}>Banner</button>{value.kind !== "category" && <button type="button" aria-pressed={detail} onClick={() => setDetail(true)}>Dettaglio</button>}</div></div>
    <div className={styles.phone} style={getClientThemeStyleVariables(palette) as CSSProperties}><div className={styles.previewStore}>{storeName}</div>{detail ? <>
      <div className={styles.detailImage}>{picture ?? <span>Nessuna immagine</span>}</div><div className={styles.phoneBody}><h2>{value.title || "Titolo promozione"}</h2><p>{value.caption}</p><p className={styles.description}>{value.description}</p><div className={styles.previewPrimary}>Attiva promozione</div></div>
    </> : <div className={styles.phoneBody}><h2>La tua prossima pizza.</h2><p>{storeName}</p><div className={styles.previewPrimary}>Sfoglia il menu</div><div className={styles.previewSecondary}>Ordine di gruppo</div>
      <div className={styles.banner}><div className={styles.bannerImage}>{picture}</div><div className={styles.bannerCopy}><strong>{value.title || "Titolo promozione"}</strong><p>{value.caption}</p></div></div>
      <div className={styles.carouselControls}><div className={styles.dots} aria-label="Prima di tre promozioni"><i /><i /><i /></div><span>Visualizza promozioni <span aria-hidden="true">→</span></span></div>
      <h3>Il menu</h3><p>Da dove vuoi iniziare?</p></div>}
      <div className={styles.previewNav}><span>Ordini</span><strong>＋ Ordina</strong><span>Carrello</span></div></div>
    <p className={styles.hint}>Anteprima della bozza. I clienti vedono la versione pubblicata.</p>
  </aside>;
}
