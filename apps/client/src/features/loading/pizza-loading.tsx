import type { CSSProperties } from "react";
import { BRAND_PALETTE } from "@pizzaos/brand";
import styles from "./pizza-loading.module.css";

/** Presentational loading state; the caller owns readiness, errors and retries. */
export function PizzaLoading({ label, compact = false }: { label: string; compact?: boolean }) {
  return <div className={`${styles.loading} ${compact ? styles.compact : styles.page}`} role="status">
    <svg className={styles.pizza} viewBox="-140 -140 280 280" aria-hidden="true" focusable="false">
      {Array.from({ length: 8 }, (_, index) => <g key={index} transform={`rotate(${index * 45})`}>
        <g className={styles.slice} style={{ "--slice-delay": `${index * 0.235}s` } as CSSProperties}>
          <path d="M1.72-4.16 1.62-89.99A90 90 0 0 1 62.48-64.77Z" className={styles.cheese} stroke={BRAND_PALETTE.navy} />
          <path d="M1.62-89.99A90 90 0 0 1 62.48-64.77L53.45-55.41A77 77 0 0 0 1.39-76.99Z" fill={BRAND_PALETTE.sand} stroke={BRAND_PALETTE.navy} />
          {index % 2 === 0
            ? <circle cx="20.28" cy="-48.97" r="8.5" fill={BRAND_PALETTE.orange} />
            : <path d="M-10 0C-3-8 6-6 10 0 3 8-6 6-10 0Z" transform="translate(20.28 -48.97) rotate(-102)" fill={BRAND_PALETTE.navy} />}
        </g>
      </g>)}
    </svg>
    <span className={styles.label}>{label}</span>
  </div>;
}
