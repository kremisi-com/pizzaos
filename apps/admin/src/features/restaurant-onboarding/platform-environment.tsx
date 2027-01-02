import { pilotOrigins, sandboxDemoOrigins, type ReleaseTarget } from "@pizzaos/domain";
import { useEffect, useRef } from "react";
import { productionAvailable } from "../production-available";
import { SandboxAccess } from "./sandbox-invite";
import styles from "./platform-environment.module.css";

const destinations = {
  pilot: { label: "Pilot", domain: "pilot.pizzaos.app" },
  sandbox: { label: "Sandbox", domain: "sandbox.pizzaos.app" },
  production: { label: "Produzione", domain: "pizzaos.app" }
} satisfies Record<ReleaseTarget, { label: string; domain: string }>;

export function PlatformEnvironment({ target, operational, sandboxAvailable = false }: { operational?: boolean; target: ReleaseTarget; sandboxAvailable?: boolean }) {
  const control = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const closeOutside = (event: Event) => {
      const element = control.current;
      if (element?.open && event.target instanceof Node && !element.contains(event.target)) element.open = false;
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
    };
  }, []);

  if (!Object.hasOwn(destinations, target)) return null;
  return <details className={styles.control} ref={control} onKeyDown={event => {
    if (event.key === "Escape" && event.currentTarget.open) {
      event.currentTarget.open = false;
      event.currentTarget.querySelector("summary")?.focus();
    }
  }}>
    <summary data-target={target} aria-label={`Ambiente: ${destinations[target].label}`}>
      {destinations[target].label}
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
        <path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" />
      </svg>
    </summary>
    <ul aria-label="Ambiente">
      {Object.entries(destinations).map(([id, { label, domain }]) => (
        <li key={id} aria-current={id === target ? "true" : undefined}>
          {target !== "production" && id === "production" && productionAvailable()
            ? <a href={pilotOrigins.admin.original + "/piattaforma"} rel="noreferrer">
                <strong>{label}</strong><small>{domain}</small>
              </a>
            : target === "sandbox" && id === "pilot"
            ? <a href={`${pilotOrigins.admin.pilot}/piattaforma`} rel="noreferrer">
                <strong>{label}</strong><small>{domain}</small>
              </a>
            : target === "pilot" && id === "sandbox" && operational
            ? <SandboxAccess />
            : target === "pilot" && id === "sandbox" && sandboxAvailable
            ? <a href={sandboxDemoOrigins.landing} target="_blank" rel="noopener noreferrer">
                <strong>{label}</strong><small>{domain}</small>
              </a>
            : <>
                <strong>{label}</strong>
                {id === target ? <span aria-hidden="true">✓</span> : <span>Non attivo</span>}
                <small>{domain}</small>
              </>}
        </li>
      ))}
    </ul>
  </details>;
}
