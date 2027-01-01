"use client";

import Image from "next/image";
import { storePromotionImagePath, type IndividualProduct, type IndividualStore, type StoreClientPalette, type StorePromotion, type StorePromotionCollection, type StorePromotionCreation, type StorePromotionsAdminApi } from "@pizzaos/domain";
import { useCallback, useEffect, useRef, useState } from "react";
import { StorePromotionEditor } from "./promotion-editor";
import { useConfirmNavigation } from "../unsaved-changes";
import { samePromotionValue } from "./editor-adapter";
import styles from "./store-promotions.module.css";

export interface StorePromotionsPanelProps { api: StorePromotionsAdminApi; storeId: string; products: IndividualProduct[]; storeName?: string; palette?: StoreClientPalette | null; refreshVersion?: number; sections?: NonNullable<IndividualStore["menu"]>["sections"]; onCampaign?(item: StorePromotion): void; onChanged?(): void; }
function status(item: StorePromotion) {
  if (!item.published) return "Bozza";
  if (item.suspended) return "Sospesa";
  if (item.published.endsAt && Date.parse(item.published.endsAt) <= Date.now()) return "Scaduta";
  if (item.published.startsAt && Date.parse(item.published.startsAt) > Date.now()) return "Programmata";
  return "Pubblicata";
}
function date(value: string) { return new Intl.DateTimeFormat("it-IT", { dateStyle: "short", timeStyle: "short" }).format(new Date(value)); }
function period(item: StorePromotion) { const value = item.published ?? item.draft; return value.startsAt || value.endsAt ? `${value.startsAt ? date(value.startsAt) : "Da subito"} → ${value.endsAt ? date(value.endsAt) : "Senza scadenza"}` : "Senza scadenza"; }

export function StorePromotionsPanel({ api, storeId, products, storeName = "", palette, refreshVersion = 0, sections = [], onCampaign, onChanged }: StorePromotionsPanelProps) {
  const [collection, setCollection] = useState<StorePromotionCollection | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("Tutti gli stati");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [dragged, setDragged] = useState<string | null>(null);
  const live = useRef(true);
  const reads = useRef(0);
  const createRequest = useRef<StorePromotionCreation | null>(null);
  const confirmNavigation = useConfirmNavigation();
  const publicProducts = new Set(products.filter(product => !product.goldenOnly).map(product => product.id));
  const categories = sections.filter(section => !section.hidden && section.productIds.some(id => publicProducts.has(id)));
  const reload = useCallback(async () => {
    const version = ++reads.current;
    const value = await api.list(storeId);
    if (live.current && version === reads.current) setCollection(value);
  }, [api, storeId]);
  useEffect(() => {
    live.current = true;
    void reload().catch(failure => { if (live.current) setError(failure instanceof Error ? failure.message : "Promozioni non disponibili."); });
    return () => { live.current = false; };
  }, [reload, refreshVersion]);
  function saved(value: StorePromotion) {
    reads.current++;
    const previous = collection?.items.find(item => item.id === value.id);
    setCollection(current => current ? { ...current, items: current.items.map(item => item.id === value.id ? value : item) } : current);
    if (!samePromotionValue(previous?.published, value.published) || previous?.suspended !== value.suspended) {
      onChanged?.();
      void reload().catch(failure => { if (live.current) setError(failure instanceof Error ? failure.message : "Promozioni non disponibili."); });
    }
  }
  async function create(duplicateId?: string, kind?: StorePromotionCreation["kind"]) {
    if (busy) return;
    if (createRequest.current && (createRequest.current.duplicateId !== duplicateId || createRequest.current.kind !== kind)) { setError("Completa il recupero della creazione precedente prima di crearne un’altra."); return; }
    const input = createRequest.current ?? { requestId: crypto.randomUUID(), ...(duplicateId ? { duplicateId } : {}), ...(kind ? { kind } : {}) };
    createRequest.current = input;
    setBusy(true); setError(""); reads.current++;
    try {
      // Reusing the request ID after a read recovers a possibly committed creation.
      await reload();
      const value = await api.create(storeId, input);
      if (!live.current) return;
      createRequest.current = null;
      setCollection(current => current ? { ...current, items: [...current.items.filter(item => item.id !== value.id), value] } : { items: [value], homeOrder: [] });
      setEditing(value.id);
      await reload();
    } catch (failure) { if (live.current) setError(failure instanceof Error ? failure.message : "Esito non verificato. Riprova con la stessa richiesta."); }
    finally { if (live.current) setBusy(false); }
  }
  async function recoverAfterFailure(failure: unknown, fallback: string) {
    if (!live.current) return;
    setError(failure instanceof Error ? failure.message : fallback);
    try {
      await reload();
    } catch {
      // Keep the original error visible until an explicit retry.
    }
  }
  async function suspend(item: StorePromotion) {
    if (busy) return;
    setBusy(true); setError(""); reads.current++;
    try { const result = await api.suspend(storeId, item.id, { revision: item.revision }); if (live.current) saved(result); }
    catch (failure) { await recoverAfterFailure(failure, "Esito non verificato. La configurazione verrà riletta."); }
    finally { if (live.current) setBusy(false); }
  }
  async function reorder(fromId: string, toId: string) {
    if (!collection || busy || fromId === toId) return;
    const expected = [...collection.homeOrder];
    const value = [...expected];
    const from = value.indexOf(fromId); const to = value.indexOf(toId);
    if (from < 0 || to < 0) return;
    value.splice(from, 1); value.splice(to, 0, fromId);
    setBusy(true); setError(""); reads.current++;
    try { const result = await api.reorder(storeId, { expected, value }); if (live.current) setCollection(result); }
    catch (failure) { await recoverAfterFailure(failure, "Ordine non verificato. Rileggi prima di riprovare."); }
    finally { if (live.current) setBusy(false); }
  }
  const selected = collection?.items.find(item => item.id === editing);
  if (selected) return <StorePromotionEditor key={`${storeId}:${selected.id}`} api={api} storeId={storeId} initial={selected} products={products} categories={categories} storeName={storeName} palette={palette} onSaved={saved} onClose={() => setEditing(null)} />;
  const ordered = collection ? [...collection.items].sort((a, b) => {
    const ai = collection.homeOrder.indexOf(a.id); const bi = collection.homeOrder.indexOf(b.id);
    return (ai < 0 ? Number.MAX_SAFE_INTEGER : ai) - (bi < 0 ? Number.MAX_SAFE_INTEGER : bi);
  }) : [];
  const items = ordered.filter(item => item.draft.title.toLocaleLowerCase("it").includes(query.toLocaleLowerCase("it")) && (filter === "Tutti gli stati" || status(item) === filter));
  return <section className={styles.panel} aria-label="Promozioni"><header className={styles.header}><div><h2>Promozioni</h2><p className={styles.hint}>Gestisci le offerte e la loro visibilità nell’app.</p></div><div className={styles.actions}><button type="button" className={styles.secondary} disabled={busy} onClick={() => { setError(""); void reload().catch(failure => { if (live.current) setError(failure instanceof Error ? failure.message : "Rilettura non riuscita."); }); }}>Aggiorna promozioni</button><button type="button" disabled={busy} onClick={() => void create()}>Nuova promozione</button><button type="button" className={styles.secondary} disabled={busy} onClick={() => void create(undefined, "category")}>Nuovo banner</button></div></header>
    {error && <div className={styles.error}><p role="alert">{error}</p>{createRequest.current && <button type="button" disabled={busy} onClick={() => void create(createRequest.current?.duplicateId, createRequest.current?.kind)}>Recupera creazione</button>}</div>}
    <div className={styles.toolbar}><label>Cerca una promozione<input type="search" value={query} onChange={event => setQuery(event.target.value)} /></label><label>Stato<select value={filter} onChange={event => setFilter(event.target.value)}>{["Tutti gli stati", "Bozza", "Pubblicata", "Programmata", "Sospesa", "Scaduta"].map(value => <option key={value}>{value}</option>)}</select></label></div>
    {!collection ? <p role="status">Caricamento delle promozioni…</p> : <div className={styles.table}><table><thead><tr><th>Promozione</th><th>Stato</th><th>Periodo</th><th>In home</th><th>Ordine</th><th>Azioni</th></tr></thead><tbody>{items.map(item => {
      const index = collection.homeOrder.indexOf(item.id);
      const reserved = (item.published ?? item.draft).audience === "monthly-award";
      return <tr key={item.id} draggable={!busy && index >= 0 && !reserved} onDragStart={() => setDragged(item.id)} onDragEnd={() => setDragged(null)} onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); if (dragged && !reserved) void reorder(dragged, item.id); setDragged(null); }}>
        <td><div className={styles.identity}>{item.draft.imageId && <Image src={storePromotionImagePath(storeId, item.draft.imageId)} width={88} height={60} alt="" unoptimized />}<div><strong>{item.draft.title || "Senza titolo"}</strong><p className={styles.caption}>{item.draft.caption}</p>{reserved && <p className={styles.caption}>Riservata al cliente del mese</p>}</div></div></td>
        <td><span className={styles.badge}>{status(item)}</span></td><td>{period(item)}</td><td>{!reserved && item.published?.inHome && !item.suspended ? "Sì" : "No"}</td>
        <td>{index >= 0 && !reserved ? <div className={styles.order}><span>{index + 1}</span><button type="button" className={styles.secondary} aria-label={`Sposta su ${item.draft.title}`} disabled={busy || index === 0} onClick={() => void reorder(item.id, collection.homeOrder[index - 1])}>↑</button><button type="button" className={styles.secondary} aria-label={`Sposta giù ${item.draft.title}`} disabled={busy || index >= collection.homeOrder.length - 1} onClick={() => void reorder(item.id, collection.homeOrder[index + 1])}>↓</button></div> : "—"}</td>
        <td><div className={styles.actions}><button type="button" className={styles.secondary} aria-label={`Modifica ${item.draft.title || "promozione"}`} disabled={busy} onClick={() => setEditing(item.id)}>Modifica</button><button type="button" className={styles.secondary} aria-label={`Duplica ${item.draft.title || "promozione"}`} disabled={busy} onClick={() => void create(item.id)}>Duplica</button>{!reserved && onCampaign && item.published && !item.suspended && status(item) !== "Scaduta" && <button type="button" className={styles.secondary} disabled={busy} onClick={() => { if (confirmNavigation()) onCampaign(item); }}>Prepara campagna</button>}{item.published && !item.suspended && <button type="button" className={styles.secondary} aria-label={`Sospendi ${item.draft.title || "promozione"}`} disabled={busy} onClick={() => void suspend(item)}>Sospendi</button>}</div></td>
      </tr>;
    })}</tbody></table>{items.length === 0 && <p className={styles.empty}>{query || filter !== "Tutti gli stati" ? "Nessuna promozione corrisponde ai filtri." : "Non ci sono ancora promozioni. Crea la prima promozione."}</p>}</div>}
    <p className={styles.hint}>Le bozze non sono visibili ai clienti. Per riordinare il carosello trascina le righe oppure usa le frecce.</p>
  </section>;
}
