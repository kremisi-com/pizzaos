import { useLayoutEffect, useRef, type ReactNode } from "react";
import styles from "./operational-board.module.css";

export type PanelActions = {
  current?: string;
  open(id: string): void;
  apply(): void;
  cancel(): void;
};

export function RulePanel({ title, actions, children }: {
  title: string;
  actions: PanelActions;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  function apply() {
    const invalid = ref.current?.querySelector<HTMLInputElement | HTMLSelectElement>("input:invalid, select:invalid");
    if (invalid) invalid.reportValidity();
    else actions.apply();
  }
  return <dialog ref={ref} aria-label={title} className={styles.drawer}
    onCancel={event => { event.preventDefault(); actions.cancel(); }}
    onKeyDown={event => {
      if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
        event.preventDefault();
        apply();
      }
    }}>
    <h3>{title}</h3>
    {children}
    <div className={styles.save}>
      <button type="button" className={styles.button} onClick={actions.cancel}>Annulla</button>
      <button type="button" className={styles.primary} onClick={apply}>Applica</button>
    </div>
  </dialog>;
}
