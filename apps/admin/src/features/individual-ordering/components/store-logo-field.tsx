"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { DEFAULT_STORE_LOGO_CROP, storeLogoImagePath, type StoreLogoApi, type StoreLogoCrop } from "@pizzaos/domain";
import { BRAND_PALETTE } from "@pizzaos/brand";
import { useImageCrop } from "@pizzaos/ui";
import { StoreLogoCropEditor } from "./store-logo-crop-editor";
import styles from "./individual-operations.module.css";

export function StoreLogoField({ storeId, name, imageId, crop, backgroundColor, onUpload, onChange, onCropChange, onBackgroundChange }: {
  storeId: string; name: string; imageId?: string | null;
  crop?: StoreLogoCrop | null; backgroundColor?: string | null;
  onUpload: StoreLogoApi["uploadLogo"]; onChange: (id: string | null) => void;
  onCropChange: (crop: StoreLogoCrop) => void;
  onBackgroundChange: (color: string | null, immediate?: boolean) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const mounted = useRef(true);
  const change = useRef(onChange);
  change.current = onChange;
  const uploading = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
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

  const color = backgroundColor && /^#[a-f\d]{6}$/i.test(backgroundColor) ? backgroundColor : BRAND_PALETTE.navy;
  const src = imageId ? storeLogoImagePath(storeId, imageId) : undefined;
  const { readImageSize, imageStyle, frameStyle } = useImageCrop(src, crop ?? DEFAULT_STORE_LOGO_CROP);
  return <div className={styles.logoField}>
    <label htmlFor="store-logo-file">Logo</label>
    {src && <div className={styles.logoPreview}><div className={styles.logoBadge} style={{ ...frameStyle, backgroundColor: color }}>
      <Image key={src} ref={readImageSize} src={src} alt={name} width={184} height={63} unoptimized
        style={imageStyle} onLoad={event => readImageSize(event.currentTarget)} />
    </div></div>}
    <input ref={input} id="store-logo-file" type="file" accept="image/png,image/jpeg,image/webp" className={styles.logoInput} disabled={busy}
      onChange={event => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; if (file) void upload(file); }} />
    <div className={styles.addressActions}>
      <button type="button" className={styles.secondary} disabled={busy} onClick={() => input.current?.click()}>{imageId ? "Sostituisci logo" : "Carica logo"}</button>
      {imageId && <button type="button" className={styles.secondary} disabled={busy} onClick={() => setEditing(true)}>Ritaglia immagine</button>}
      {imageId && <button type="button" className={styles.secondary} disabled={busy} onClick={() => { setError(""); onChange(null); }}>Rimuovi logo</button>}
    </div>
    <div className={styles.logoColors}>
      <label>Colore dello sfondo<input type="color" value={color} onChange={event => onBackgroundChange(event.target.value, true)} /></label>
      <label>Codice colore dello sfondo<input value={backgroundColor ?? BRAND_PALETTE.navy} required pattern="#[a-fA-F0-9]{6}" maxLength={7}
        onChange={event => onBackgroundChange(event.target.value)} /></label>
      <button type="button" className={styles.secondary} onClick={() => onBackgroundChange(null, true)}>Ripristina colore</button>
    </div>
    <p>Il colore dello sfondo è visibile nelle aree trasparenti del logo.</p>
    <p>PNG, JPEG o WebP fino a 5 MB. Il logo viene ottimizzato mantenendo proporzioni e trasparenza.</p>
    {busy && <p role="status">Caricamento logo…</p>}
    {error && <p role="alert">{error}</p>}
    {editing && src && <StoreLogoCropEditor src={src} name={name} crop={crop} backgroundColor={color}
      onApply={next => { setEditing(false); onCropChange(next); }} onClose={() => setEditing(false)} />}
  </div>;
}
