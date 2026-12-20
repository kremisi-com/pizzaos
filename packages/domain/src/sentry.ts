export const sentryModes = { monitor: "Monitoraggio", assisted: "Assistita", automatic: "Automatica" } as const;
export type SentryMode = keyof typeof sentryModes;
export const sentryDiagnoses = ["DDL ridondante", "Auth.js normalizzato a Error, route filtrata", "Onboarding Stripe", "Causa incerta", "Causa confermata", "In diagnosi"] as const;
export const sentryBlocks = ["Log Vercel non accessibili (403)", "Causa incerta", "Dipendenza esterna", "Credenziali", "Permessi o sicurezza", "Migrazione operativa", "Pagamenti", "Comportamento commerciale", "Revisione richiesta", "Prova del percorso mancante", "Regressione"] as const;
export const sentryStages = ["Diagnosi", "Riprodotta", "In correzione", "PR", "In coda", "Integrata", "Pubblicata", "Risolta"] as const;
export const sentryResults = ["In corso", "Superati", "Falliti"] as const;

export interface SentryObservation {
  issue: string;
  severity: "error" | "fatal" | null;
  eventsInTwoHours: number | null;
  observedAt: string | null;
  diagnosis: typeof sentryDiagnoses[number];
  stage: typeof sentryStages[number];
  prs: number[];
  head: string | null;
  tests: typeof sentryResults[number] | null;
  ci: typeof sentryResults[number] | null;
  run: number | null;
  release: string | null;
  pathSucceeded: boolean | null;
  clean30m: boolean | null;
  blocks: (typeof sentryBlocks[number])[];
}

export type SentryCandidate = { pr: number; head: string };
export type SentryApproval = { approved: SentryCandidate; expected: number; observationRevision: number };
export interface SentryState {
  mode: SentryMode;
  revision: number;
  history: { revision: number; at: string; value: { mode: SentryMode } | SentryApproval | (SentryObservation & { policy: number }) }[];
}
export type SentryChange = SentryApproval | { expected: number; mode: SentryMode };

// History is newest first. A superseded or omitted link cannot keep a stale PR eligible.
export function sentryDecision(state: SentryState, target: SentryCandidate) {
  const linked = new Set<string>();
  for (const { value } of state.history) {
    if ("prs" in value && value.prs.includes(target.pr)) linked.add(value.issue);
  }
  if (!linked.size) return;
  let revision = 0;
  const approval = state.history.find(({ value }) => "approved" in value && value.expected === state.revision
    && value.approved.pr === target.pr && value.approved.head === target.head);
  let approved = !!approval;
  const seen = new Set<string>();
  for (const row of state.history) {
    const item = row.value;
    if (!("issue" in item) || !linked.has(item.issue)) continue;
    const valid = item.policy === state.revision && item.head === target.head && item.prs.at(-1) === target.pr
      && !item.blocks.length && item.diagnosis === "Causa confermata" && item.tests === "Superati"
      && item.ci === "Superati" && ["PR", "In coda", "Integrata"].includes(item.stage);
    if (!seen.has(item.issue)) {
      if (!valid) return;
      seen.add(item.issue);
      revision = Math.max(revision, row.revision);
    }
    if (!valid && approval && row.revision > approval.revision) approved = false;
  }
  return { revision, allowed: state.mode === "automatic" || (state.mode === "assisted" && approved) };
}
