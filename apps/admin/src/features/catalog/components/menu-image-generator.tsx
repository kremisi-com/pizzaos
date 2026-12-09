"use client";

import { menuImagePath, type MenuImageGeneration, type MenuImageGenerationApi, type StartMenuImageGeneration, type StoreClientPalette } from "@pizzaos/domain";
import { getClientThemeStyleVariables } from "@pizzaos/brand";
import { Button } from "@pizzaos/ui";
import Image from "next/image";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import styles from "./menu-image-generator.module.css";
import type { MenuPhotoContent } from "./menu-product-photo";

export interface MenuImageGeneratorProps {
  imagePath?: (storeId: string, imageId: string) => string;
  photoContent?: MenuPhotoContent;
  api: MenuImageGenerationApi;
  storeId: string;
  draftId: string;
  productId: string;
  imageId?: string;
  disabled?: boolean;
  published?: boolean;
  palette?: StoreClientPalette | null;
  uploadImage: (file: File) => Promise<{ id: string }>;
  onUse: (imageId: string) => boolean | Promise<boolean>;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : "Operazione non riuscita. Riprova.";
}
function code(error: unknown): string | undefined {
  return typeof error === "object" && error !== null && "code" in error && typeof error.code === "string" ? error.code : undefined;
}
function active(result: MenuImageGeneration | null): boolean {
  return result?.status === "queued" || result?.status === "running";
}

/** Image generation never writes the menu. The owning editor applies the chosen image. */
export function MenuImageGenerator({ imagePath = menuImagePath, photoContent, api, storeId, draftId, productId, imageId, disabled = false, published = false, palette, uploadImage, onUse }: MenuImageGeneratorProps) {
  const identity = JSON.stringify([storeId, draftId, productId]);
  const titleId = useId();
  const readVersion = useRef(0);
  const operation = useRef(false);
  const current = useRef({ identity, imageId, onUse, disabled });
  current.current = { identity, imageId, onUse, disabled };
  const mounted = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const restoreFocus = useCallback(() => trigger.current?.focus(), []);
  const expectedImage = useRef<string | undefined>(imageId);
  const request = useRef<StartMenuImageGeneration | null>(null);
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"data" | "photo">("data");
  const [source, setSource] = useState<{ id: string; name: string } | null>(null);
  const [instructions, setInstructions] = useState("");
  const [result, setResult] = useState<MenuImageGeneration | null>(null);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [reconcile, setReconcile] = useState(false);
  const valid = () => mounted.current && current.current.identity === identity;
  const matches = (value: MenuImageGeneration) => value.draftId === draftId && value.productId === productId;

  useEffect(() => {
    mounted.current = true;
    let live = true;
    const version = ++readVersion.current;
    operation.current = false;
    setOpen(false); setResult(null); setError(""); setSource(null); setInstructions("");
    setMode("data"); setSending(false); setUploading(false); setApplying(false); setReconcile(false);
    request.current = null;
    void api.latest(storeId, draftId, productId).then(value => {
      if (live && readVersion.current === version && current.current.identity === identity && (!value || value.draftId === draftId && value.productId === productId)) setResult(value);
    }).catch(() => { /* Opening the panel provides an explicit retry of this read. */ });
    return () => { live = false; mounted.current = false; };
  }, [api, storeId, draftId, productId, identity]);

  useEffect(() => {
    if (!open) return;
    const target = dialog.current;
    target?.showModal();
    return () => { target?.close(); restoreFocus(); };
  }, [open, restoreFocus]);

  useEffect(() => {
    if (!open || !result || !active(result)) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const resultId = result.id;
    async function read() {
      try {
        const next = await api.get(storeId, resultId);
        if (!live || current.current.identity !== identity || next.draftId !== draftId || next.productId !== productId) return;
        setResult(next); setError("");
        if (active(next)) timer = setTimeout(() => void read(), 2000);
      } catch (failure) {
        if (!live || current.current.identity !== identity) return;
        setError(message(failure));
        timer = setTimeout(() => void read(), 4000);
      }
    }
    timer = setTimeout(() => void read(), 1500);
    return () => { live = false; clearTimeout(timer); };
  }, [api, storeId, draftId, productId, identity, open, result]);

  async function show() {
    expectedImage.current = imageId;
    setOpen(true); setError("");
    if (operation.current || request.current) return;
    const version = ++readVersion.current;
    try {
      const value = await api.latest(storeId, draftId, productId);
      if (valid() && readVersion.current === version && (!value || matches(value))) setResult(value);
    } catch (failure) { if (valid() && readVersion.current === version) setError(message(failure)); }
  }

  async function upload(file: File) {
    if (operation.current || request.current || reconcile || active(result)) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 2 * 1024 * 1024) {
      setError("Scegli una foto JPEG, PNG o WebP da 2 MB o meno."); return;
    }
    setUploading(true); setError("");
    try {
      const photo = await uploadImage(file);
      if (valid()) { setSource({ id: photo.id, name: file.name }); request.current = null; }
    } catch (failure) { if (valid()) setError(message(failure)); }
    finally { if (valid()) setUploading(false); }
  }

  async function reconcileRequest() {
    const pending = request.current;
    if (!pending || operation.current) return;
    operation.current = true;
    ++readVersion.current;
    setSending(true); setError("");
    try {
      const value = await api.get(storeId, pending.requestId);
      if (valid() && matches(value)) { setResult(value); setReconcile(false); request.current = null; }
    } catch (failure) {
      if (!valid()) return;
      if (code(failure) === "not_found") {
        setReconcile(false);
        setError("La richiesta non risulta accettata. Puoi riprovare mantenendo la stessa richiesta.");
      } else setError("Esito non verificato. Verifica nuovamente prima di generare un’altra immagine.");
    } finally { if (valid()) { setSending(false); operation.current = false; } }
  }

  async function generate() {
    if (operation.current || sending || uploading || active(result) || current.current.disabled || reconcile) return;
    const sourceImageId = mode === "photo" ? source?.id ?? imageId : undefined;
    if (mode === "photo" && !sourceImageId) { setError("Carica una foto di partenza."); return; }
    const input = request.current ?? { requestId: crypto.randomUUID(), draftId, productId,
      ...(sourceImageId ? { sourceImageId } : {}), ...(instructions.trim() ? { instructions: instructions.trim() } : {}) };
    request.current = input;
    operation.current = true;
    ++readVersion.current;
    setSending(true); setError("");
    try {
      const value = await api.start(storeId, input);
      if (valid() && matches(value)) { setResult(value); request.current = null; setReconcile(false); }
    } catch (failure) {
      if (!valid()) return;
      // Reconcile first: a lost response may follow a committed, paid operation.
      try {
        const value = await api.get(storeId, input.requestId);
        if (valid() && matches(value)) { setResult(value); request.current = null; setReconcile(false); }
      } catch (readFailure) {
        if (!valid()) return;
        const missing = code(readFailure) === "not_found";
        if (missing && ["invalid_input", "unauthorized", "forbidden", "not_found"].includes(code(failure) ?? "")) request.current = null;
        setReconcile(!missing);
        setError(missing ? message(failure) : "Esito non verificato. Verifica la richiesta prima di riprovare.");
      }
    } finally { if (valid()) { setSending(false); operation.current = false; } }
  }

  async function applyImage() {
    if (!result?.imageId || result.status !== "succeeded" || !matches(result) || applying || !valid() || current.current.disabled) return;
    if (current.current.imageId !== expectedImage.current) {
      setError("La foto del prodotto è cambiata. Chiudi e riapri il pannello per verificare la foto corrente prima di applicare l’anteprima."); return;
    }
    setApplying(true); setError("");
    try {
      const applied = await current.current.onUse(result.imageId);
      if (valid()) {
        if (applied) setOpen(false);
        else setError(published
          ? "Il menu è cambiato. Verifica la foto corrente prima di applicare l’anteprima."
          : "La bozza è cambiata. Verifica la foto corrente prima di applicare l’anteprima.");
      }
    } catch (failure) { if (valid()) setError(message(failure)); }
    finally { if (valid()) setApplying(false); }
  }

  const saveHint = published ? "La foto viene pubblicata quando confermi." : "La modifica viene salvata nella bozza.";
  const pending = active(result);
  const lockedInput = sending || pending || uploading || reconcile || request.current !== null;
  const colors = getClientThemeStyleVariables(palette);
  const primary = colors["--pizzaos-color-primary"];
  const secondary = colors["--pizzaos-color-secondary"];
  const ready = result?.status === "succeeded" && !!result.imageId && result.imageId !== imageId;
  const launch = <button ref={trigger} type="button" className={styles.launch} onClick={() => void show()}>
    <span aria-hidden="true">&#10022;</span> {ready ? "Vedi immagine generata" : "Genera con AI"}
    {pending && <span className={styles.badge} aria-hidden="true">In corso</span>}
  </button>;
  const useButton = <Button type="button" disabled={disabled || applying || sending || uploading || pending}
    onClick={() => void applyImage()}>Usa questa immagine</Button>;
  return <>
    {photoContent ? <div className={styles.photoContent}>
      {ready ? <>
        <p className={styles.previewLabel}>Immagine generata</p>
        <Image src={imagePath(storeId, result.imageId!)} alt="Anteprima generata del prodotto" width={480} height={480} unoptimized className={styles.inlinePreview} />
        {!open && error && <p role="alert" className={styles.error}>{error}</p>}
        <div className={styles.photoActions}>{useButton}
          <button ref={trigger} type="button" className={styles.secondary} disabled={applying} onClick={() => void show()}>Rigenera</button></div>
        <p className={styles.saveHint}>{saveHint}</p>
      </> : <>{photoContent.photo}<div className={styles.photoActions}>{launch}{photoContent.uploadControl}</div>
        <p className={styles.saveHint}>JPEG, PNG o WebP · massimo 2 MB</p>{photoContent.removeControl}</>}
    </div> : launch}
    {open && <dialog ref={dialog} className={styles.dialog} aria-labelledby={titleId}
      onCancel={event => { event.preventDefault(); if (!applying) setOpen(false); }}>
      <header className={styles.header}><h2 id={titleId}>Genera immagine</h2>
        <button type="button" aria-label="Chiudi generazione immagine" disabled={applying} onClick={() => setOpen(false)}>×</button></header>
      <fieldset className={styles.source} disabled={lockedInput}>
        <legend>Da dove vuoi partire?</legend>
        <label><input type="radio" name="image-generation-source" checked={mode === "data"} onChange={() => { setMode("data"); request.current = null; }} />Dati del prodotto</label>
        <label><input type="radio" name="image-generation-source" checked={mode === "photo"} onChange={() => { setMode("photo"); request.current = null; }} />Una foto</label>
      </fieldset>
      {mode === "data" ? <p className={styles.hint}>Usiamo titolo, descrizione e ingredienti del prodotto salvato.</p> : <div className={styles.reference}>
        {(source?.id ?? imageId) && <Image src={imagePath(storeId, source?.id ?? imageId!)} alt="Foto di partenza" width={100} height={100} unoptimized />}
        <div><p>{source?.name ?? (imageId ? "Foto attuale del prodotto" : "Carica una foto di partenza")}</p>
          <label className={styles.upload}>Carica foto di partenza<input aria-label="Carica foto di partenza" type="file" accept="image/jpeg,image/png,image/webp"
            disabled={lockedInput} onChange={event => { const file = event.target.files?.[0]; if (file) void upload(file); event.target.value = ""; }} /></label>
          <p className={styles.hint}>Manteniamo il prodotto, miglioriamo la presentazione. JPEG, PNG o WebP · massimo 2 MB.</p></div>
      </div>}
      <div className={styles.palette}><span className={styles.swatch} style={{ backgroundColor: primary }} /><span className={styles.swatch} style={{ backgroundColor: secondary }} />
        <div><strong>Colori del locale</strong><p>Usati automaticamente per sfondo e accenti.</p></div></div>
      <label className={styles.instructions}>Indicazioni aggiuntive (facoltative)<textarea value={instructions} maxLength={1000} rows={2}
        disabled={lockedInput} placeholder="Es. inquadratura dall’alto" onChange={event => { setInstructions(event.target.value); request.current = null; }} /></label>
      {disabled && <p className={styles.hint}>{published
        ? "Attendi il salvataggio del menu prima di generare."
        : "Attendi il salvataggio della bozza prima di generare."}</p>}
      {(pending || sending || uploading) && <p role="status">{uploading ? "Caricamento della foto…" : sending ? "Verifica della richiesta…" : "Generazione in corso. Puoi chiudere il pannello e continuare a lavorare."}</p>}
      {error && <p role="alert" className={styles.error}>{error}</p>}
      {result?.status === "failed" && <p role="alert" className={styles.error}>{result.message ?? "Generazione non riuscita. Puoi riprovare."}</p>}
      {result?.status === "uncertain" && <p role="alert" className={styles.error}>{result.message ?? "L’esito della generazione non è verificabile. Una nuova generazione può comportare un altro consumo."}</p>}
      {result?.status === "succeeded" && result.imageId && <section className={styles.preview} aria-label="Anteprima generata"><h3>Immagine generata</h3>
        <Image src={imagePath(storeId, result.imageId)} alt="Anteprima generata del prodotto" width={512} height={512} unoptimized /></section>}
      <footer className={styles.footer}>
        {ready && useButton}
        {reconcile ? <Button type="button" disabled={sending} onClick={() => void reconcileRequest()}>Verifica esito</Button> : <Button type="button" variant={result?.status === "succeeded" ? "secondary" : "primary"}
          disabled={disabled || sending || uploading || pending || applying} onClick={() => void generate()}>{result ? "Rigenera" : "Genera immagine"}</Button>}
        <p>{saveHint}</p>
      </footer>
    </dialog>}
  </>;
}
