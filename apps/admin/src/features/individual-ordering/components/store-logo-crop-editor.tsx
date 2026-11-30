"use client";

import { useCallback, useEffect, useId, useRef, useState, type PointerEvent } from "react";
import Image from "next/image";
import { DEFAULT_STORE_LOGO_CROP, STORE_LOGO_FRAME_RATIO, STORE_LOGO_MAX_ZOOM, type StoreLogoCrop } from "@pizzaos/domain";
import styles from "./individual-operations.module.css";

const clamp = (value: number) => Math.max(0, Math.min(1, value));

export function StoreLogoCropEditor({ src, name, crop, backgroundColor, onApply, onClose }: {
  src: string; name: string; crop?: StoreLogoCrop | null; backgroundColor: string;
  onApply: (crop: StoreLogoCrop) => void; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [draft, setDraft] = useState<StoreLogoCrop>(() => ({ ...(crop ?? DEFAULT_STORE_LOGO_CROP) }));
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [failed, setFailed] = useState(false);
  const readImageSize = useCallback((image: HTMLImageElement | null) => {
    if (!image?.naturalWidth) return;
    const width = image.naturalWidth, height = image.naturalHeight;
    setSize(current => current.width === width && current.height === height ? current : { width, height });
  }, []);
  const drag = useRef<{ pointerId: number; x: number; y: number; crop: StoreLogoCrop; overflowX: number; overflowY: number } | null>(null);
  useEffect(() => {
    const modal = dialog.current;
    const opener = document.activeElement;
    modal?.showModal();
    return () => { modal?.close(); if (opener instanceof HTMLElement && opener.isConnected) opener.focus(); };
  }, []);

  function begin(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || !size.width || failed) return;
    event.preventDefault();
    event.currentTarget.focus();
    const frame = event.currentTarget.getBoundingClientRect();
    const scale = Math.max(frame.width / size.width, frame.height / size.height) * draft.zoom;
    drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, crop: draft,
      overflowX: Math.max(0, size.width * scale - frame.width), overflowY: Math.max(0, size.height * scale - frame.height) };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    const start = drag.current;
    if (!start || start.pointerId !== event.pointerId) return;
    setDraft({ ...start.crop,
      x: start.overflowX ? clamp(start.crop.x - (event.clientX - start.x) / start.overflowX) : start.crop.x,
      y: start.overflowY ? clamp(start.crop.y - (event.clientY - start.y) / start.overflowY) : start.crop.y });
  }
  const position = `${draft.x * 100}% ${draft.y * 100}%`;
  return <dialog ref={dialog} className={styles.logoCropDialog} aria-labelledby={title}
    onCancel={event => { event.preventDefault(); onClose(); }}>
    <h3 id={title}>Ritaglia immagine</h3>
    <p>Trascina l’immagine o usa le frecce. Regola lo zoom per scegliere il ritaglio.</p>
    <div role="group" aria-label="Anteprima ritaglio logo" tabIndex={0} className={styles.logoCropFrame}
      style={{ aspectRatio: STORE_LOGO_FRAME_RATIO, backgroundColor }}
      onPointerDown={begin} onPointerMove={move} onPointerUp={() => { drag.current = null; }}
      onPointerCancel={() => { drag.current = null; }} onLostPointerCapture={() => { drag.current = null; }}
      onKeyDown={event => {
        if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
        event.preventDefault();
        const step = event.shiftKey ? .1 : .02;
        setDraft(current => ({ ...current,
          x: clamp(current.x + (event.key === "ArrowLeft" ? step : event.key === "ArrowRight" ? -step : 0)),
          y: clamp(current.y + (event.key === "ArrowUp" ? step : event.key === "ArrowDown" ? -step : 0)) }));
      }}>
      <Image ref={readImageSize} loading="eager" src={src} alt={name} width={512} height={175} unoptimized draggable={false}
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", objectPosition: position,
          transform: `scale(${draft.zoom})`, transformOrigin: position }}
        onLoad={event => readImageSize(event.currentTarget)}
        onError={() => setFailed(true)} />
    </div>
    {failed && <p role="alert">Impossibile caricare il logo per il ritaglio. Riprova.</p>}
    <label>Zoom<input className={styles.logoZoom} type="range" min={1} max={STORE_LOGO_MAX_ZOOM} step={.1} value={draft.zoom}
      onChange={event => setDraft(current => ({ ...current, zoom: Number(event.target.value) }))} /></label>
    <p>{Math.round(draft.zoom * 100)}%</p>
    <div className={styles.addressActions}>
      <button type="button" className={styles.secondary} onClick={() => setDraft({ ...DEFAULT_STORE_LOGO_CROP })}>Ripristina ritaglio</button>
      <button type="button" className={styles.secondary} onClick={onClose}>Annulla</button>
      <button type="button" disabled={failed || !size.width} onClick={() => onApply(draft)}>Applica ritaglio</button>
    </div>
  </dialog>;
}
