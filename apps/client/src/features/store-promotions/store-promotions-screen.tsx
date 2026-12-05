"use client";

import { PizzaLoading } from "@/features/loading";
import Image from "next/image";
import { storePromotionImagePath, type IndividualLine, type PublicStorePromotion, type StorePromotionActivation, type StorePromotionContext, type StorePromotionsClientApi } from "@pizzaos/domain";
import { useEffect, useRef, useState } from "react";
import { MenuProductConfigurator } from "../menu";
import { promotionBoundaryDelay, promotionMoney, promotionOfferLabel, promotionPreviewCatalog, promotionUnitPrice } from "./promotion-model";
import styles from "./store-promotions.module.css";

type Pending = { requestId: string; expectedRevision: number; expectedCatalogRevision: string; line: IndividualLine; groupId?: string };
const pendingKey = (store: string, promotion: string) => `pizzaos.offer-add.${store}.${promotion}`;

/** Recover only browser-owned composition and retry identity; ownership remains in HttpOnly cookies. */
function recoverPending(key: string): Pending | null {
  try {
    const raw: unknown = JSON.parse(sessionStorage.getItem(key) ?? "null");
    if (!raw || typeof raw !== "object" || !("requestId" in raw) || typeof raw.requestId !== "string"
      || !("expectedRevision" in raw) || typeof raw.expectedRevision !== "number" || !Number.isSafeInteger(raw.expectedRevision)
      || !("expectedCatalogRevision" in raw) || typeof raw.expectedCatalogRevision !== "string"
      || !("line" in raw) || !raw.line || typeof raw.line !== "object") return null;
    const line = raw.line as Partial<IndividualLine>;
    if (typeof line.productId !== "string" || line.quantity !== 1 || typeof line.notes !== "string" || !Array.isArray(line.optionIds)) return null;
    if ("groupId" in raw && typeof raw.groupId !== "string") return null;
    return { requestId: raw.requestId, expectedRevision: raw.expectedRevision, expectedCatalogRevision: raw.expectedCatalogRevision, line: line as IndividualLine, ...("groupId" in raw ? { groupId: raw.groupId as string } : {}) };
  } catch { return null; }
}

export function StorePromotionsScreen({ api, storeId, promotionId, groupId, onAdd, disabled = false, refreshVersion = 0 }: {
  api: StorePromotionsClientApi; storeId: string; promotionId?: string; groupId?: string;
  onAdd?: (activation: StorePromotionActivation) => Promise<void>; disabled?: boolean; refreshVersion?: number;
}) {
  const [items, setItems] = useState<PublicStorePromotion[]>([]);
  const [context, setContext] = useState<StorePromotionContext | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [configuring, setConfiguring] = useState(false);
  const [busy, setBusy] = useState(false);
  const [added, setAdded] = useState(false);
  const [retry, setRetry] = useState(0);
  const [pending, setPending] = useState<Pending | null>(null);
  const inFlight = useRef(false);
  const alive = useRef(true);
  const listVersion = promotionId ? 0 : refreshVersion;
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setLoading(true); setError(""); setContext(null); setAdded(false);
    setPending(promotionId ? recoverPending(pendingKey(storeId, promotionId)) : null);
    const request = promotionId ? api.context(storeId, promotionId).then(value => { if (active) setContext(value); })
      : (api.schedule ? api.schedule(storeId) : api.list(storeId).then(items => ({ items, nextChangeAt: null, serverNow: undefined })))
        .then(({ items, nextChangeAt, serverNow }) => { if (active) {
          setItems(items);
          if (nextChangeAt) timer = setTimeout(() => setRetry(value => value + 1), promotionBoundaryDelay(nextChangeAt, serverNow));
        } });
    void request.catch(failure => { if (active) setError(failure instanceof Error ? failure.message : "Promozione non disponibile."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; if (timer !== undefined) clearTimeout(timer); };
  }, [api, storeId, promotionId, retry, listVersion]);

  async function add(input: Pending) {
    if (!promotionId || !onAdd || inFlight.current || disabled) return;
    if (input.groupId !== groupId) { setError("Il carrello è cambiato. Recupera le tue scelte prima di continuare."); return; }
    inFlight.current = true; setBusy(true); setError(""); setPending(input); setConfiguring(false);
    let confirmed = false;
    try { sessionStorage.setItem(pendingKey(storeId, promotionId), JSON.stringify(input)); } catch { /* The same retry remains in memory. */ }
    try {
      const activation = await api.activate(storeId, promotionId, input);
      confirmed = true;
      if (!alive.current) return;
      await onAdd(activation);
      try { sessionStorage.removeItem(pendingKey(storeId, promotionId)); } catch { /* A recovered duplicate is recognized by activation id. */ }
      if (alive.current) { setPending(null); setAdded(true); }
    } catch (failure) {
      const code = failure && typeof failure === "object" && "code" in failure ? String(failure.code) : "";
      if (!confirmed && ["revision_conflict", "customization_changed", "not_found", "product_unavailable", "invalid_input", "forbidden", "group_closed", "slot_unavailable"].includes(code)) {
        try { sessionStorage.removeItem(pendingKey(storeId, promotionId)); } catch { /* No activation was confirmed. */ }
        if (alive.current) setPending(null);
      }
      if (alive.current) setError(failure instanceof Error ? failure.message : "Esito da verificare. Riprova l’aggiunta originale.");
    } finally { inFlight.current = false; if (alive.current) setBusy(false); }
  }

  const promotion = context?.promotion;
  const catalog = context && promotionPreviewCatalog(context.catalog, context.promotion);
  const product = catalog?.products.find(item => item.id === promotion?.productId);
  return <main className={styles.page}>
    <a href={promotionId ? `/ordina/promozioni?sede=${encodeURIComponent(storeId)}` : "/ordina"}>← {promotionId ? "Promozioni" : "Menu"}</a>
    {loading && <PizzaLoading label="Caricamento delle promozioni…" />}
    {error && <div role="alert" className={styles.error}><p>{error}</p>{!pending && <button type="button" onClick={() => setRetry(value => value + 1)}>Riprova caricamento</button>}</div>}
    {pending && <div className={styles.notice}><p>Un’aggiunta è da completare. Recupera il tentativo originale prima di scegliere un’altra offerta.</p>
      <button className={styles.primary} type="button" disabled={busy || disabled} onClick={() => void add(pending)}>{busy ? "Verifica dell’aggiunta…" : "Recupera aggiunta"}</button></div>}
    {!promotionId && !loading && <><h1>Promozioni</h1>{!items.length && !error && <p>Non ci sono promozioni disponibili.</p>}
      <div className={styles.list}>{items.map(item => <a className={styles.banner} key={item.id} href={`/ordina/promozioni/${encodeURIComponent(item.id)}?sede=${encodeURIComponent(storeId)}`}>
        {item.imageId && <Image fill sizes="(max-width: 700px) 95vw, 700px" className={styles.bannerImage} src={storePromotionImagePath(storeId, item.imageId)} alt=""
          style={{ objectPosition: `${item.imagePosition.x * 100}% ${item.imagePosition.y * 100}%` }} />}
        <div className={styles.bannerText}><h2>{item.title}</h2><p>{item.caption}</p></div>
      </a>)}</div></>}
    {promotion && <>
      {promotion.imageId && <div className={styles.hero}><Image fill sizes="(max-width: 800px) 100vw, 800px" src={storePromotionImagePath(storeId, promotion.imageId)} alt=""
        style={{ objectPosition: `${promotion.imagePosition.x * 100}% ${promotion.imagePosition.y * 100}%` }} /></div>}
      <h1>{promotion.title}</h1><p>{promotion.caption}</p><p className={styles.description}>{promotion.description}</p>
      <div className={styles.offer}><strong>{promotionOfferLabel(promotion.offer)}</strong>
        <p>{product?.name}</p>{promotion.offer.kind !== "price" && <p>Extra e supplementi esclusi.</p>}
        {product && context && <p>Prezzo base in promozione: {promotionMoney(promotionUnitPrice(context.catalog, promotion, product.priceCents))}</p>}
      </div>
      {!pending && !added && <button className={styles.primary} type="button" disabled={busy || disabled || !product?.available || !catalog?.acceptingOrders || !onAdd}
        onClick={() => setConfiguring(true)}>Attiva promozione</button>}
      {product && !product.available && <p role="status">Il prodotto non è attualmente disponibile.</p>}
    </>}
    {added && <div className={styles.notice} role="status"><p>Promozione aggiunta al carrello.</p><a href="/ordina/carrello">Vai al carrello →</a>
      {promotion && <button className={styles.edit} type="button" onClick={() => { setAdded(false); setConfiguring(true); }}>Aggiungi un’altra promozione</button>}</div>}
    {configuring && catalog && product && <MenuProductConfigurator store={catalog} product={product} quantity={1} quantityLimit={1} avoid={[]} disabled={busy || disabled}
      unitPrice={original => promotion && context ? promotionUnitPrice(context.catalog, promotion, original) : original}
      onClose={() => setConfiguring(false)} onSave={line => { if (promotion && context) void add({ requestId: crypto.randomUUID(), expectedRevision: promotion.revision, expectedCatalogRevision: context.catalogRevision, line: { ...line, quantity: 1 }, ...(groupId ? { groupId } : {}) }); }} />}
  </main>;
}
