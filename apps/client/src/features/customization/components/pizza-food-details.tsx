"use client";

import type { MenuComposition } from "@pizzaos/domain";
import { useEffect, useState } from "react";
import { AllergenDetailsScreen } from "./allergen-details-screen";
import { allergenSymbol } from "./allergen-icon";
import styles from "./pizza-food-details.module.css";

export function PizzaFoodDetails({ composition, productName, emptyMessage = "Componi la tua pizza" }: {
  composition: Pick<MenuComposition, "ingredients" | "contains" | "mayContain">;
  productName: string;
  emptyMessage?: string;
}) {
  const [toast, setToast] = useState<{ message: string } | null>(null);
  const [showAllergens, setShowAllergens] = useState(false);
  const hasAllergens = composition.contains.length > 0 || composition.mayContain.length > 0;
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  function allergenIcon(label: string, mayContain: boolean) {
    const icon = allergenSymbol(label);
    const relation = mayContain ? "Può Contenere" : "Contiene";
    return <button key={`${mayContain}:${label}`} type="button" className={`${styles.icon} ${mayContain ? styles.possible : ""}`}
      aria-label={`${relation} ${label}`} onClick={() => setToast({ message: `${icon} ${relation} ${label}` })}>
      <span aria-hidden="true">{icon}</span>
    </button>;
  }

  return <div className={styles.details}>
    <p>{composition.ingredients.join(", ") || emptyMessage}</p>
    {hasAllergens && <div className={styles.icons} role="group" aria-label="Allergeni della composizione">
      {composition.contains.map(label => allergenIcon(label, false))}
      {composition.mayContain.map(label => allergenIcon(label, true))}
    </div>}
    {hasAllergens && <button type="button" className={styles.link} aria-haspopup="dialog" onClick={() => {
      setToast(null);
      setShowAllergens(true);
    }}>Allergeni</button>}
    {showAllergens && <AllergenDetailsScreen productName={productName} composition={composition}
      onClose={() => setShowAllergens(false)} />}
    <div role="status" aria-live="polite" aria-atomic="true">
      {toast && <div className={styles.toast}>{toast.message}</div>}
    </div>
  </div>;
}
