"use client";
import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { DEFAULT_STORE_HEADER_URL, storeHeaderImagePath, type StoreHeaderApi } from "@pizzaos/domain";
import styles from "./individual-operations.module.css";
export function StoreHeaderField({ storeId, imageId, onUpload, onChange }: {
  storeId: string; imageId?: string | null;
  onUpload: StoreHeaderApi["uploadHeader"]; onChange: (id: string | null) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const mounted = useRef(true);
  const change = useRef(onChange);
  change.current = onChange;
  const uploading = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  async function upload(file: File) {
    if (uploading.current) return;
    uploading.current = true; setBusy(true); setError("");
    try {
      const { id } = await onUpload(storeId, file);
      if (mounted.current) change.current(id);
    } catch (failure) {
      if (mounted.current) setError(failure instanceof Error ? failure.message : "Caricamento immagine header non riuscito. Riprova.");
    } finally {
      uploading.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  return <div className={styles.logoField}>
    <label htmlFor="store-header-file">Immagine header</label>
    <Image src={imageId ? storeHeaderImagePath(storeId, imageId) : DEFAULT_STORE_HEADER_URL}
      alt="Anteprima immagine header" width={600} height={240} unoptimized
      style={{ width: "100%", maxWidth: 600, height: 240, objectFit: "cover", borderRadius: 12 }} />
    <input ref={input} id="store-header-file" type="file" accept="image/png,image/jpeg,image/webp" className={styles.logoInput} disabled={busy}
      onChange={event => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; if (file) void upload(file); }} />
    <div className={styles.addressActions}>
      <button type="button" className={styles.secondary} disabled={busy} onClick={() => input.current?.click()}>{imageId ? "Sostituisci immagine header" : "Carica immagine header"}</button>
      {imageId && <button type="button" className={styles.secondary} disabled={busy} onClick={() => { setError(""); onChange(null); }}>Ripristina immagine predefinita</button>}
    </div>
    <p>PNG, JPEG o WebP fino a 5 MB. Senza un’immagine personalizzata viene mostrata quella predefinita.</p>
    {busy && <p role="status">Caricamento immagine header…</p>}
    {error && <p role="alert">{error}</p>}
  </div>;
}
