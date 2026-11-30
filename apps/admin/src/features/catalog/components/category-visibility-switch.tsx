import styles from "./category-visibility-switch.module.css";

export function CategoryVisibilitySwitch({ name, hidden, onChange }: {
  name: string; hidden: boolean; onChange: (hidden: boolean) => void;
}) {
  return <span className={styles.control}>
    <svg className={`${styles.icon} ${!hidden ? styles.active : ""}`} width="20" height="20" viewBox="0 0 24 24"
      fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true" focusable="false">
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" />
    </svg>
    <button type="button" role="switch" className={styles.switch} aria-checked={hidden}
      aria-label={`Nascondi categoria ${name}`} title={hidden ? "Categoria nascosta" : "Categoria visibile"}
      onClick={() => onChange(!hidden)}>
      <span className={styles.track}><span className={styles.thumb} /></span>
    </button>
    <svg className={`${styles.icon} ${hidden ? styles.active : ""}`} width="20" height="20" viewBox="0 0 24 24"
      fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true" focusable="false">
      <path d="m3 3 18 18M10.6 5.1 12 5c6.5 0 10 7 10 7a20.4 20.4 0 0 1-3.3 4.4M6.1 6.1A22.3 22.3 0 0 0 2 12s3.5 7 10 7a11.6 11.6 0 0 0 5.9-1.7M9.9 9.9a3 3 0 0 0 4.2 4.2" />
    </svg>
  </span>;
}
