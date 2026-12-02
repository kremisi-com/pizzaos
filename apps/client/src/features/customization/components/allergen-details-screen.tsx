"use client";

import type { MenuComposition } from "@pizzaos/domain";
import { useEffect, useId, useRef } from "react";
import { allergenSymbol } from "./allergen-icon";
import styles from "./allergen-details-screen.module.css";

export function AllergenDetailsScreen({ productName, composition, onClose }: {
  productName: string;
  composition: Pick<MenuComposition, "contains" | "mayContain">;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const panel = dialog.current;
    const trigger = document.activeElement;
    panel?.showModal();
    return () => {
      panel?.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);

  const allergens = [
    ...composition.contains.map(label => ({ label, possible: false })),
    ...composition.mayContain.map(label => ({ label, possible: true }))
  ];
  return <dialog ref={dialog} className={styles.dialog} aria-labelledby={titleId}
    onCancel={event => { event.preventDefault(); event.stopPropagation(); onClose(); }}>
    <div className={styles.page}>
      <button type="button" className={styles.back} onClick={onClose}><span aria-hidden="true">←</span> Indietro</button>
      <h1 id={titleId}>Allergeni</h1>
      <p className={styles.product}>{productName}</p>
      <ul className={styles.list}>
        {allergens.map(({ label, possible }) => <li key={`${possible}:${label}`} className={styles.row}>
          <span className={`${styles.icon} ${possible ? styles.possible : ""}`} aria-hidden="true">
            <span>{allergenSymbol(label)}</span>
          </span>
          <div><h2>{label}</h2><p>{possible ? "Può contenere" : "Contiene"}</p></div>
        </li>)}
      </ul>
    </div>
  </dialog>;
}
