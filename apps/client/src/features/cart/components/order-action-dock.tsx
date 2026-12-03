"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import styles from "./order-action-dock.module.css";

const money = (cents: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" }).format(cents / 100);

/** A viewport action above the navigation; the root footer reserves its measured height. */
export function OrderActionDock({ label, amount, message, children, testId, breakdown }: {
  label: string; amount: number | null; message?: ReactNode; children: ReactNode; testId?: string; breakdown?: ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  const id = useId();
  useEffect(() => {
    const viewport = window.visualViewport;
    const dock = ref.current;
    if (!viewport || !dock) return;
    let fullHeight = Math.max(window.innerHeight, viewport.height);
    let keyboardOpen = false;
    const sync = () => {
      // Pinch zoom also shrinks the visual viewport, but must keep actions available.
      if (viewport.scale !== 1) {
        keyboardOpen = false;
        dock.dataset.keyboardOpen = "false";
        return;
      }
      const focused = document.activeElement;
      const editing = focused instanceof HTMLElement && (focused.matches(
        'textarea, input:not([type="radio"]):not([type="checkbox"]):not([type="button"]):not([type="submit"]):not([type="range"]):not([type="color"]):not([type="file"])'
      ) || focused.isContentEditable || focused.tagName === "IFRAME");
      fullHeight = Math.max(fullHeight, window.innerHeight, viewport.height);
      keyboardOpen = (editing || keyboardOpen) && fullHeight - viewport.height > 150;
      dock.dataset.keyboardOpen = String(keyboardOpen);
    };
    const reset = () => { fullHeight = viewport.height; keyboardOpen = false; sync(); };
    sync();
    viewport.addEventListener("resize", sync);
    document.addEventListener("focusin", sync);
    window.addEventListener("orientationchange", reset);
    return () => {
      viewport.removeEventListener("resize", sync);
      document.removeEventListener("focusin", sync);
      window.removeEventListener("orientationchange", reset);
    };
  }, []);
  useEffect(() => {
    const dock = ref.current;
    if (!dock || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const measured = dock.getBoundingClientRect().height;
      document.body.style.setProperty("--client-action-dock-height", `${measured}px`);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(dock);
    return () => { observer.disconnect(); document.body.style.removeProperty("--client-action-dock-height"); };
  }, []);
  return <aside ref={ref} className={styles.dock} aria-label="Riepilogo ordine" aria-describedby={message ? id : undefined} data-testid={testId}>
    {breakdown && <div className={styles.breakdown}>{breakdown}</div>}
    <div className={styles.totalRow}><span>{label}</span><strong>{amount === null ? "—" : money(amount)}</strong></div>
    {message && <div id={id} className={styles.nextStep} role="status">{message}</div>}
    <div className={styles.action}>{children}</div>
  </aside>;
}
