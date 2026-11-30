"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { storeLogoImagePath, type StoreLogoApi } from "@pizzaos/domain";
import styles from "./individual-operations.module.css";

export function StoreLogoField({ storeId, name, imageId, onUpload, onChange }: {
  storeId: string; name: string; imageId?: string | null;
  onUpload: StoreLogoApi["uploadLogo"]; onChange: (id: string | null) => void;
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
      if (mounted.current) setError(failure instanceof Error ? failure.message : "Caricamento logo non riuscito. Riprova.");
    } finally {
      uploading.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  return <div className={styles.logoField}>
    <label htmlFor="store-logo-file">Logo</label>
    {imageId && <div className={styles.logoPreview}><Image src={storeLogoImagePath(storeId, imageId)} alt={name} width={160} height={96} unoptimized /></div>}
    <input ref={input} id="store-logo-file" type="file" accept="image/png,image/jpeg,image/webp" className={styles.logoInput} disabled={busy}
      onChange={event => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; if (file) void upload(file); }} />
    <div className={styles.addressActions}>
      <button type="button" className={styles.secondary} disabled={busy} onClick={() => input.current?.click()}>{imageId ? "Sostituisci logo" : "Carica logo"}</button>
      {imageId && <button type="button" className={styles.secondary} disabled={busy} onClick={() => { setError(""); onChange(null); }}>Rimuovi logo</button>}
    </div>
    <p>PNG, JPEG o WebP fino a 5 MB. Il logo viene ottimizzato mantenendo proporzioni e trasparenza.</p>
    {busy && <p role="status">Caricamento logo…</p>}
    {error && <p role="alert">{error}</p>}
  </div>;
}
