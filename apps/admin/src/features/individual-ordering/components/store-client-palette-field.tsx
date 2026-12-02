"use client";

import { BRAND_PALETTE, getClientThemeStyleVariables } from "@pizzaos/brand";
import type { StoreClientPalette } from "@pizzaos/domain";
import { useEffect, useState, type CSSProperties } from "react";
import styles from "./individual-operations.module.css";

const defaults: StoreClientPalette = { primary: BRAND_PALETTE.action, secondary: BRAND_PALETTE.navy };
const validColor = (value: string) => /^#[a-f\d]{6}$/i.test(value);

export function StoreClientPaletteField({ palette, onChange }: {
  palette?: StoreClientPalette | null;
  onChange: (palette: StoreClientPalette | null, immediate?: boolean) => void;
}) {
  const [codes, setCodes] = useState(palette ?? defaults);
  const primary = palette?.primary ?? defaults.primary;
  const secondary = palette?.secondary ?? defaults.secondary;
  useEffect(() => { setCodes({ primary, secondary }); }, [primary, secondary]);
  const preview = validColor(codes.primary) && validColor(codes.secondary) ? codes : palette;
  function change(key: keyof StoreClientPalette, value: string, immediate: boolean) {
    const next = { ...codes, [key]: value };
    setCodes(next);
    if (validColor(next.primary) && validColor(next.secondary)) onChange(next, immediate);
  }
  return <section className={styles.paletteField} aria-label="Colori del client">
    <h3>Colori del client</h3>
    <p>Scegli i due colori del locale. Sfumature e contrasto del testo vengono adattati automaticamente.</p>
    <div className={styles.formGrid}>{(["primary", "secondary"] as const).map(key => {
      const label = key === "primary" ? "Colore primario" : "Colore secondario";
      return <div key={key} className={styles.logoColors}>
        <label>{label}<input type="text" required pattern="#[a-fA-F0-9]{6}" maxLength={7} value={codes[key]}
          onChange={event => change(key, event.target.value, false)} /></label>
        <label>Selettore {label.toLowerCase()}<input type="color" value={validColor(codes[key]) ? codes[key] : defaults[key]}
          onChange={event => change(key, event.target.value, true)} /></label>
      </div>;
    })}</div>
    <div className={styles.palettePreview} style={getClientThemeStyleVariables(preview) as CSSProperties} aria-label="Anteprima colori del client">
      <span className={styles.palettePrimary}>Ordina</span><span className={styles.paletteSecondary}>Carrello</span>
      <span className={styles.paletteSelection}>Selezione</span>
    </div>
    <button type="button" className={styles.secondary} onClick={() => { setCodes(defaults); onChange(null, true); }}>Ripristina colori PizzaOS</button>
  </section>;
}
