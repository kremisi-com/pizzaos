"use client";

import { useEffect, useId, useRef, useState, type PointerEvent } from "react";
import Image from "next/image";
import { DEFAULT_STORE_LOGO_CROP, STORE_LOGO_FRAME_RATIO, STORE_LOGO_MAX_ZOOM, STORE_LOGO_MIN_ZOOM, type StoreLogoCrop } from "@pizzaos/domain";
import { useImageCrop } from "@pizzaos/ui";
import styles from "./individual-operations.module.css";

const clamp = (value: number) => Math.max(0, Math.min(1, value));

function imageSpace(frame: DOMRect, size: { width: number; height: number }, zoom: number) {
  const scale = Math.max(frame.width / size.width, frame.height / size.height) * zoom;
  return { x: frame.width - size.width * scale, y: frame.height - size.height * scale };
}

export function StoreLogoCropEditor({ src, name, crop, backgroundColor, onApply, onClose }: {
  src: string; name: string; crop?: StoreLogoCrop | null; backgroundColor: string;
  onApply: (crop: StoreLogoCrop) => void; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [draft, setDraft] = useState<StoreLogoCrop>(() => ({ ...(crop ?? DEFAULT_STORE_LOGO_CROP) }));
  const { size, readImageSize, imageStyle, frameStyle } = useImageCrop(src, draft);
  const [failed, setFailed] = useState(false);
  const drag = useRef<{ pointerId: number; x: number; y: number; crop: StoreLogoCrop; space: { x: number; y: number } } | null>(null);
  useEffect(() => {
    const modal = dialog.current;
    const opener = document.activeElement;
    modal?.showModal();
    return () => { modal?.close(); if (opener instanceof HTMLElement && opener.isConnected) opener.focus(); };
  }, []);

  function begin(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || !size || failed) return;
    event.preventDefault();
    event.currentTarget.focus();
    drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, crop: draft,
      space: imageSpace(event.currentTarget.getBoundingClientRect(), size, draft.zoom) };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    const start = drag.current;
    if (!start || start.pointerId !== event.pointerId) return;
    setDraft({ ...start.crop,
      x: Math.abs(start.space.x) >= .01 ? clamp(start.crop.x + (event.clientX - start.x) / start.space.x) : start.crop.x,
      y: Math.abs(start.space.y) >= .01 ? clamp(start.crop.y + (event.clientY - start.y) / start.space.y) : start.crop.y });
  }
  const showMargins = Boolean(frameStyle && size && !failed);
  const zoomPercentage = `${Math.round(draft.zoom * 100)}%`;
  return <dialog ref={dialog} className={styles.logoCropDialog} aria-labelledby={title}
    onCancel={event => { event.preventDefault(); onClose(); }}>
    <h3 id={title}>Ritaglia immagine</h3>
    <p>Trascina l’immagine o usa le frecce. Regola lo zoom per scegliere il ritaglio.</p>
    <div role="group" aria-label="Anteprima ritaglio logo" tabIndex={0}
      className={showMargins ? `${styles.logoCropFrame} ${styles.logoCropMargins}` : styles.logoCropFrame}
      style={{ ...frameStyle, aspectRatio: STORE_LOGO_FRAME_RATIO, backgroundColor }}
      onPointerDown={begin} onPointerMove={move} onPointerUp={() => { drag.current = null; }}
      onPointerCancel={() => { drag.current = null; }} onLostPointerCapture={() => { drag.current = null; }}
      onKeyDown={event => {
        if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
        event.preventDefault();
        if (!size || failed) return;
        const step = event.shiftKey ? .1 : .02;
        const bounds = event.currentTarget.getBoundingClientRect();
        const horizontal = event.key === "ArrowLeft" || event.key === "ArrowRight";
        const axis = horizontal ? "x" : "y";
        const direction = event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 1;
        setDraft(current => ({ ...current,
          [axis]: clamp(current[axis] + direction * step * (imageSpace(bounds, size, current.zoom)[axis] > .01 ? 1 : -1)) }));
      }}>
      <Image key={src} ref={readImageSize} loading="eager" src={src} alt={name} width={512} height={175} unoptimized draggable={false}
        style={{ ...imageStyle, backgroundColor: showMargins ? backgroundColor : undefined }}
        onLoad={event => readImageSize(event.currentTarget)}
        onError={() => setFailed(true)} />
    </div>
    {failed && <p role="alert">Impossibile caricare il logo per il ritaglio. Riprova.</p>}
    <label>Zoom<input className={styles.logoZoom} type="range" min={STORE_LOGO_MIN_ZOOM} max={STORE_LOGO_MAX_ZOOM} step={.05} value={draft.zoom}
      aria-valuetext={zoomPercentage}
      onChange={event => setDraft(current => ({ ...current, zoom: Number(event.target.value) }))} /></label>
    <p>{zoomPercentage}</p>
    <div className={styles.addressActions}>
      <button type="button" className={styles.secondary} onClick={() => setDraft({ ...DEFAULT_STORE_LOGO_CROP })}>Ripristina ritaglio</button>
      <button type="button" className={styles.secondary} onClick={onClose}>Annulla</button>
      <button type="button" disabled={failed || !size} onClick={() => onApply(draft)}>Applica ritaglio</button>
    </div>
  </dialog>;
}
