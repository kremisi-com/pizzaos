"use client";

import Image from "next/image";
import { storePromotionImagePath, type IndividualProduct, type IndividualStore, type StoreClientPalette, type StorePromotion, type StorePromotionContent, type StorePromotionsAdminApi } from "@pizzaos/domain";
import { useEffect, useRef, useState } from "react";
import { useAutosaveController } from "../autosave";
import { useConfirmNavigation, useUnsavedChanges } from "../unsaved-changes";
import { MenuImageGenerator } from "../catalog";
import { promotionEditorAdapter, samePromotionValue } from "./editor-adapter";
import { PromotionPreview } from "./promotion-preview";
import styles from "./store-promotions.module.css";

export interface StorePromotionEditorProps {
  api: StorePromotionsAdminApi; storeId: string; initial: StorePromotion; products: IndividualProduct[];
  categories?: NonNullable<IndividualStore["menu"]>["sections"];
  storeName?: string; palette?: StoreClientPalette | null; onSaved(value: StorePromotion): void; onClose(): void;
}
function message(error: unknown) { return error instanceof Error ? error.message : "Operazione non riuscita. La bozza è conservata."; }
function datetime(value: string | null) { if (!value) return ""; const date = new Date(value); return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16); }
function iso(value: string) { return value ? new Date(value).toISOString() : null; }

/** A resource-keyed editor; expected/value writes run through the app-local autosave lifecycle. */
export function StorePromotionEditor({ api, storeId, initial, products, categories = [], storeName = "", palette, onSaved, onClose }: StorePromotionEditorProps) {
  const active = useRef(true);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const { controller, snapshot } = useAutosaveController(initial, promotionEditorAdapter(api, storeId, initial.id, () => active.current, onSaved));
  const [tab, setTab] = useState<"Contenuto" | "Offerta" | "Visibilità">("Contenuto");
  const [detail, setDetail] = useState(false);
  const [crop, setCrop] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [publicationPending, setPublicationPending] = useState<StorePromotion | null>(null);
  const confirmNavigation = useConfirmNavigation();
  useUnsavedChanges(snapshot.hasUnsavedChanges || snapshot.state === "saving");
  useEffect(() => { controller.receiveRemote(initial); }, [controller, initial]);
  const value = snapshot.draft.draft;
  const reserved = value.audience === "monthly-award";
  const offer = value.offer;
  const saved = !snapshot.hasUnsavedChanges && snapshot.state === "idle";
  const locked = busy || publicationPending !== null;
  function change<K extends keyof StorePromotionContent>(key: K, next: StorePromotionContent[K], immediate = false) {
    const current = controller.getSnapshot().draft;
    const draft = { ...current, draft: { ...current.draft, [key]: next } };
    if (immediate) controller.enqueue(draft); else controller.setDraft(draft);
  }
  function changeAudience(audience: NonNullable<StorePromotionContent["audience"]>) {
    const current = controller.getSnapshot().draft;
    controller.enqueue({ ...current, draft: { ...current.draft, audience, inHome: audience === "public" && current.draft.inHome } });
  }
  function flush() { controller.enqueue(controller.getSnapshot().draft); }
  async function upload(file: File) {
    if (busy) return;
    const expected = controller.getSnapshot().draft.draft.imageId;
    setBusy(true); setError("");
    try {
      const result = await api.uploadImage(storeId, file);
      if (!active.current) return;
      if (controller.getSnapshot().draft.draft.imageId !== expected) throw new Error("L’immagine è cambiata durante il caricamento. Ripeti dopo aver verificato la bozza.");
      change("imageId", result.imageId, true);
    } catch (failure) { if (active.current) setError(message(failure)); }
    finally { if (active.current) setBusy(false); }
  }
  async function reconcilePublication(expected: StorePromotion) {
    const current = (await api.list(storeId)).items.find(item => item.id === expected.id);
    if (!active.current) return;
    if (current && !current.suspended && samePromotionValue(current.published, expected.draft)) {
      controller.reset(current); onSaved(current); setPublicationPending(null); setError("");
    } else if (current && current.revision === expected.revision) {
      setPublicationPending(null); setError("La pubblicazione non risulta applicata. Puoi riprovare.");
    } else { setPublicationPending(null); setError("La promozione è cambiata. La bozza è conservata; verifica la versione salvata prima di ripubblicare."); }
  }
  async function publish() {
    const current = controller.getSnapshot();
    if (current.hasUnsavedChanges || current.state !== "idle" || busy || publicationPending) return;
    const expected = current.baseline;
    setBusy(true); setError("");
    try { const result = await api.publish(storeId, initial.id, { revision: expected.revision }); if (active.current) { controller.reset(result); onSaved(result); } }
    catch (failure) {
      if (!active.current) return;
      setError(message(failure)); setPublicationPending(expected);
      try { await reconcilePublication(expected); } catch { if (active.current) setError("Esito della pubblicazione non verificato. Verifica prima di riprovare."); }
    } finally { if (active.current) setBusy(false); }
  }
  const photo = <div className={styles.photo}>{value.imageId ? <Image src={storePromotionImagePath(storeId, value.imageId)} alt="Immagine della promozione" fill sizes="600px" unoptimized style={{ objectFit: "cover", objectPosition: `${value.imagePosition.x * 100}% ${value.imagePosition.y * 100}%` }} /> : <span>Nessuna immagine</span>}</div>;
  const uploadControl = <label className={styles.upload}>Carica immagine<input type="file" aria-label="Carica immagine della promozione" accept="image/jpeg,image/png,image/webp" disabled={locked} onChange={event => { const file = event.target.files?.[0]; if (file) void upload(file); event.target.value = ""; }} /></label>;
  return <section className={styles.panel} aria-label="Modifica promozione"><header className={styles.header}><div><p className={styles.hint}>Marketing / Promozioni</p><h2>Modifica promozione</h2><p role="status" className={styles.hint}>{snapshot.state === "saving" ? "Salvataggio in corso…" : snapshot.hasUnsavedChanges ? "Modifiche da salvare" : "Bozza salvata"}</p></div>
    <div className={styles.actions}><button type="button" className={styles.secondary} disabled={busy || snapshot.state === "saving"} onClick={() => { if (confirmNavigation()) onClose(); }}>Torna alle promozioni</button><button type="button" disabled={!saved || locked} onClick={() => void publish()}>Pubblica</button></div></header>
    {Boolean(error || snapshot.error) && <div className={styles.error}><p role="alert">{error || message(snapshot.error)}</p>
      {["uncertain", "failed"].includes(snapshot.state) && <button type="button" onClick={() => controller.retry()}>Riprova salvataggio</button>}
      {snapshot.state === "conflict" && <button type="button" disabled={busy} onClick={() => {
        if (!confirmNavigation()) return;
        setBusy(true);
        void api.list(storeId).then(result => {
          if (!active.current) return;
          const remote = result.items.find(item => item.id === initial.id);
          if (!remote) throw new Error("La promozione non è più disponibile. La bozza è conservata.");
          controller.reset(remote); onSaved(remote); setError("");
        }).catch(failure => { if (active.current) setError(message(failure)); }).finally(() => { if (active.current) setBusy(false); });
      }}>Ricarica e scarta la bozza locale</button>}
      {publicationPending && <button type="button" disabled={busy} onClick={() => { setBusy(true); void reconcilePublication(publicationPending).catch(failure => { if (active.current) setError(message(failure)); }).finally(() => { if (active.current) setBusy(false); }); }}>Verifica pubblicazione</button>}</div>}
    <div className={styles.editorGrid}><div className={styles.card}><div className={styles.tabs} role="group" aria-label="Sezioni della promozione">{(["Contenuto", "Offerta", "Visibilità"] as const).map(item => <button key={item} type="button" aria-pressed={tab === item} onClick={() => setTab(item)}>{item === "Offerta" && value.kind === "category" ? "Categoria" : item}</button>)}</div>
      <fieldset disabled={locked} className={styles.fields}>{tab === "Contenuto" && <>
        <label>Titolo<input value={value.title} maxLength={100} onChange={event => change("title", event.target.value)} onBlur={flush} /></label>
        <label>Didascalia breve<input value={value.caption} maxLength={500} onChange={event => change("caption", event.target.value)} onBlur={flush} /></label><p className={styles.hint}>Nel banner: massimo due righe, poi …</p>
        <label>Descrizione<textarea rows={4} value={value.description} maxLength={10000} onChange={event => change("description", event.target.value)} onBlur={flush} /></label>
        <h3>Immagine</h3>{api.imageGeneration && value.productId ? <MenuImageGenerator api={api.imageGeneration} imagePath={storePromotionImagePath} palette={palette} storeId={storeId} draftId={initial.id} productId={value.productId} imageId={value.imageId ?? undefined} disabled={!saved || locked}
          uploadImage={async file => ({ id: (await api.uploadImage(storeId, file)).imageId })}
          onUse={imageId => { if (!active.current || !saved || locked || controller.getSnapshot().draft.draft.imageId !== value.imageId) return false; change("imageId", imageId, true); return true; }}
          photoContent={{ photo, uploadControl, removeControl: value.imageId ? <button className={styles.secondary} type="button" onClick={() => change("imageId", null, true)}>Rimuovi immagine</button> : null }} /> : <>{photo}{uploadControl}{value.imageId && <button type="button" className={styles.secondary} onClick={() => change("imageId", null, true)}>Rimuovi immagine</button>}{value.kind !== "category" && <p className={styles.hint}>Seleziona e salva il prodotto nella scheda Offerta per generare l’immagine con AI.</p>}</>}
        {value.imageId && <><button type="button" className={styles.secondary} onClick={() => setCrop(open => !open)}>Regola ritaglio</button>{crop && <div className={styles.twoColumns}><label>Posizione orizzontale<input type="range" min={0} max={1} step={0.01} value={value.imagePosition.x} onChange={event => change("imagePosition", { ...value.imagePosition, x: Number(event.target.value) })} onPointerUp={flush} onKeyUp={flush} /></label><label>Posizione verticale<input type="range" min={0} max={1} step={0.01} value={value.imagePosition.y} onChange={event => change("imagePosition", { ...value.imagePosition, y: Number(event.target.value) })} onPointerUp={flush} onKeyUp={flush} /></label></div>}</>}
      </>}{tab === "Offerta" && value.kind === "category" && <label>Categoria del menu<select value={value.categoryId ?? ""} onChange={event => change("categoryId", event.target.value || null, true)}>
        <option value="">Seleziona dal menu pubblicato</option>
        {value.categoryId && !categories.some(category => category.id === value.categoryId) && <option value={value.categoryId}>Categoria non disponibile</option>}
        {categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}
      </select></label>}{tab === "Offerta" && offer && <>
        <label>Prodotto o Menu/Box<select aria-label="Prodotto o Menu/Box" value={value.productId} onChange={event => change("productId", event.target.value, true)}><option value="">Seleziona dal menu pubblicato</option>{!products.some(product => product.id === value.productId) && value.productId && <option value={value.productId}>Prodotto non più presente</option>}{products.map(product => <option key={product.id} value={product.id}>{product.name}{product.standaloneAvailable === false ? " · Categoria nascosta" : ""}</option>)}</select></label>
        <p className={styles.hint}>Prodotti e combinazioni si configurano nel Menu. Puoi collegare anche prodotti di categorie nascoste.</p>
        <label>Formula<select aria-label="Formula" value={offer.kind} onChange={event => { const kind = event.target.value; if (kind === "price" || kind === "percent" || kind === "fixed") change("offer", { kind, value: offer.value }, true); }}><option value="price">Prezzo promozionale</option><option value="percent">Sconto percentuale</option><option value="fixed">Sconto fisso</option></select></label>
        <label>{offer.kind === "percent" ? "Sconto (%)" : offer.kind === "price" ? "Prezzo promozionale (€)" : "Sconto (€)"}<input type="number" min={0} max={offer.kind === "percent" ? 100 : 1000000} step="0.01" value={offer.value / 100} onChange={event => change("offer", { ...offer, value: Math.round(Number(event.target.value) * 100) })} onBlur={flush} /></label>
        <p className={styles.hint}>L’offerta riguarda il prezzo base. Extra e supplementi si aggiungono a parte. {reserved ? "Il premio consente al vincitore di acquistare una sola unità." : "Ogni attivazione aggiunge una configurazione; puoi ripeterla senza limiti."}</p>
      </>}{tab === "Visibilità" && <>
        {offer && <label>Destinazione<select aria-label="Destinazione" value={value.audience ?? "public"} onChange={event => changeAudience(event.target.value === "monthly-award" ? "monthly-award" : "public")}>
          <option value="public">Promozione pubblica</option><option value="monthly-award">Riservata al cliente del mese</option>
        </select></label>}
        {!reserved && <label className={styles.check}><input type="checkbox" checked={value.inHome} onChange={event => change("inHome", event.target.checked, true)} />{value.kind === "category" ? "Mostra il banner nel menu" : "Mostra nella home"}</label>}
        <div className={styles.twoColumns}><label>Inizio<input type="datetime-local" value={datetime(value.startsAt)} onChange={event => change("startsAt", iso(event.target.value), true)} /></label><label>Fine<input type="datetime-local" value={datetime(value.endsAt)} onChange={event => change("endsAt", iso(event.target.value), true)} /></label></div>
        <p className={styles.hint}>Date e orari nel fuso del dispositivo. Lascia vuoti per non impostare limiti. {reserved ? "Pubblica il modello per selezionarlo tra i premi del cliente del mese." : "La pubblicazione rende visibile la promozione nel periodo indicato."}</p>
        {offer && <p className={styles.hint}>Le attivazioni già confermate conservano le proprie condizioni fino all’invio dell’ordine, anche dopo scadenza o sospensione.</p>}
      </>}</fieldset></div>
      <PromotionPreview storeId={storeId} storeName={storeName} palette={palette} value={value} detail={detail} setDetail={setDetail} /></div>
  </section>;
}
