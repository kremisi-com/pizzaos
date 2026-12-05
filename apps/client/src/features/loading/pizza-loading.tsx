import type { CSSProperties } from "react";
import styles from "./pizza-loading.module.css";

type SliceStyle = CSSProperties & Record<"--slice-delay" | "--slice-x" | "--slice-y", string>;

// Separate sectors of the approved illustration without redrawing its artwork.
const slices = Array.from({ length: 8 }, (_, index) => {
  const start = -Math.PI / 2 + index * Math.PI / 4;
  const end = start + Math.PI / 4;
  const middle = (start + end) / 2;
  const point = (angle: number) => `${(50 + 150 * Math.cos(angle)).toFixed(3)}% ${(50 + 150 * Math.sin(angle)).toFixed(3)}%`;
  return {
    clipPath: `polygon(50% 50%,${point(start)},${point(end)})`,
    "--slice-delay": `${index * 0.235}s`,
    "--slice-x": `${(12 * Math.cos(middle)).toFixed(2)}px`,
    "--slice-y": `${(12 * Math.sin(middle)).toFixed(2)}px`,
  } satisfies SliceStyle;
});

/** Presentational loading state; the caller owns readiness, errors and retries. */
export function PizzaLoading({ label, compact = false }: { label: string; compact?: boolean }) {
  return <div className={`${styles.loading} ${compact ? styles.compact : styles.page}`} role="status">
    <div className={styles.pizza} aria-hidden="true">
      {slices.map((style, index) => <span key={index} className={styles.slice} style={style} />)}
    </div>
    <span className={styles.label}>{label}</span>
  </div>;
}

/** Persistent layout decoration; individual callers retain accessible status ownership. */
export function PageLoadingPresentation() {
  return <div className={styles.presentation} data-client-page-loader aria-hidden="true">
    <div className={styles.pizza} aria-hidden="true">
      {slices.map((style, index) => <span key={index} className={styles.slice} style={style} />)}
    </div>
  </div>;
}
