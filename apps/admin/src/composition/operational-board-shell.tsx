"use client";

import type {
  IndividualAction, IndividualStore, OperationalBoard, OperationalBoardOrder, OperationalRun, OperationalSettings,
  OperationalSettingsPatch, OperationalSetup, OperationalWorkView
} from "@pizzaos/domain";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { OperationalBoardView, OperationalRules } from "../features/orders";
import { sameStoreValue } from "../features/individual-ordering";
import { UnsavedChangesProvider } from "../features/unsaved-changes";
import { adminHref, operationalBoardHref } from "./admin-navigation";
import { useAdminToast } from "./admin-toast";
import { createIndividualApi, IndividualApiError } from "./api/individual-api";
import { createDeliveryDispatchOptionsApi } from "./api/rider-delivery-api";
import { usePilotUpdates } from "./use-pilot-updates";
import shellStyles from "./admin-shell.module.css";
import styles from "./operational-board-shell.module.css";

type Snapshot = { board?: OperationalBoard; setup?: OperationalSetup; catalog?: IndividualStore };
type ShellProps = { storeId: string; superadmin: boolean; rules: boolean };
const unavailable = "Il servizio non è disponibile. Riprova tra poco.";
const messageOf = (failure: unknown) => failure instanceof Error ? failure.message : unavailable;
const uncertain = (failure: unknown) => failure instanceof IndividualApiError && failure.uncertain;

export function OperationalBoardShell(props: ShellProps) {
  return <UnsavedChangesProvider><OperationalBoardContent key={`${props.storeId}:${props.rules}`} {...props} /></UnsavedChangesProvider>;
}

export function OnboardingRules({ storeId, refreshVersion }: { storeId: string; refreshVersion: number }) {
  return <OperationalBoardContent key={storeId} storeId={storeId} superadmin={false} rules embeddedVersion={refreshVersion} />;
}

function OperationalBoardContent({ storeId, superadmin, rules, embeddedVersion }: ShellProps & { embeddedVersion?: number }) {
  const embedded = embeddedVersion !== undefined;
  const notify = useAdminToast();
  const api = useMemo(() => createIndividualApi(), []);
  const dispatchApi = useMemo(() => createDeliveryDispatchOptionsApi(), []);
  const [data, setData] = useState<Snapshot>({});
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState("");
  const [feedback, setFeedback] = useState("");
  const [dispatchVersion, setDispatchVersion] = useState(0);
  const live = useRef(false);
  const generation = useRef(0);
  const aboard = useRef<Snapshot>({});
  const write = useRef(false);
  const afterWrite = useRef(false);
  const metadataVersion = useRef(0);
  const latestMetadata = useRef(-1);
  const requests = useRef(new Map<string, string>());

  function report(message: string, tone: "success" | "error") {
    if (!live.current) return;
    if (embedded) notify(message, tone);
    else setFeedback(message);
  }

  const refresh = useCallback(async ({ metadata = false, duringWrite = false } = {}): Promise<Snapshot | null> => {
    if (metadata) metadataVersion.current += 1;
    if (write.current && !duringWrite) {
      afterWrite.current = true;
      return null;
    }
    const currentGeneration = ++generation.current;
    const requestedMetadata = metadataVersion.current;
    const needsMetadata = latestMetadata.current !== requestedMetadata || !aboard.current.setup || (!embedded && !aboard.current.catalog);
    const isCurrent = () => live.current && generation.current === currentGeneration;
    try {
      const [board, setup, catalog] = await Promise.all([
        rules ? undefined : api.board(storeId),
        rules || needsMetadata ? api.setup(storeId) : aboard.current.setup,
        needsMetadata && !embedded ? api.catalog(storeId) : aboard.current.catalog
      ]);
      if (!isCurrent()) return null;
      const snapshot = { board, setup, catalog };
      aboard.current = snapshot;
      setData(snapshot);
      setDispatchVersion(version => version + 1);
      if (needsMetadata) latestMetadata.current = requestedMetadata;
      setProblem("");
      return snapshot;
    } catch (failure) {
      if (!isCurrent()) return null;
      if (failure instanceof IndividualApiError && [401, 403, 404].includes(failure.status)) {
        aboard.current = {};
        setData({});
      }
      setProblem(messageOf(failure));
      return null;
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [api, embedded, rules, storeId]);

  useEffect(() => {
    live.current = true;
    return () => { live.current = false; generation.current += 1; };
  }, []);

  useEffect(() => { void refresh(); }, [refresh, embeddedVersion]);

  useEffect(() => {
    const board = data.board;
    if (!board) return;
    const measuredAt = Date.parse(board.serverTime);
    const nextForecast = Math.min(...board.orders.flatMap(row => row.work)
      .filter(work => work.state === "started" && work.estimatedReadyAt)
      .map(work => Date.parse(work.estimatedReadyAt ?? ""))
      .filter(instant => instant > measuredAt));
    if (!Number.isFinite(nextForecast)) return;
    const timer = window.setTimeout(() => void refresh(), nextForecast - measuredAt + 1000);
    return () => window.clearTimeout(timer);
  }, [data.board, refresh]);

  usePilotUpdates(embedded ? [] : [{ kind: "store", id: storeId }], signals => {
    const topics = new Set(signals.filter(signal => signal.scopeId === storeId).map(signal => signal.topic));
    const metadata = signals.length === 0 || topics.has("catalog") || topics.has("access") || topics.has("deliveries");
    if (metadata || topics.has("orders")) void refresh({ metadata });
  });

  function requestId(intent: string) {
    const existing = requests.current.get(intent);
    if (existing) return existing;
    const id = crypto.randomUUID();
    requests.current.set(intent, id);
    return id;
  }

  async function mutate<T>(command: () => Promise<T>, reconcile?: (current: Snapshot) => T | undefined): Promise<{ confirmed: boolean; value?: T; failure?: unknown }> {
    if (write.current || problem || !aboard.current.setup) return { confirmed: false };
    write.current = true;
    generation.current += 1;
    setPending(true);
    setFeedback("");
    let result: T | undefined;
    let failure: unknown;
    try {
      result = await command();
    } catch (error) {
      failure = error;
    }
    if (!live.current) return { confirmed: false };
    afterWrite.current = false;
    const current = await refresh({ duringWrite: true });
    if (!live.current) return { confirmed: false };
    write.current = false;
    setPending(false);
    if (afterWrite.current) void refresh();
    if (!current) {
      report("Verifica l’esito prima di riprovare.", "error");
      return { confirmed: false, failure };
    }
    if (!failure) return { confirmed: true, value: result };
    if (uncertain(failure) && reconcile) {
      const observed = reconcile(current);
      if (observed !== undefined) return { confirmed: true, value: observed };
    }
    report(messageOf(failure), "error");
    return { confirmed: false, failure };
  }

  async function onWork(row: OperationalBoardOrder, task: OperationalWorkView) {
    if (task.state === "ready") return false;
    const action = task.state === "pending" ? "start" : "ready";
    const key = JSON.stringify([row.order.id, task.id, action, row.routingToken]);
    const outcome = await mutate(() => api.updateWork(storeId, row.order.id, {
      workId: task.id, action, expected: task.state as "pending" | "started", routingToken: row.routingToken, requestId: requestId(key)
    }), current => {
      const observed = current.board?.orders.find(item => item.order.id === row.order.id);
      const state = observed?.work.find(work => work.id === task.id)?.state;
      return (action === "start" ? state === "started" || state === "ready" : state === "ready") ? observed?.order : undefined;
    });
    if (outcome.confirmed) requests.current.delete(key);
    return outcome.confirmed;
  }

  async function onAction(orderId: string, input: IndividualAction) {
    const outcome = await mutate(() => api.action(orderId, input));
    if (input.action === "dispatch" && !outcome.confirmed) throw outcome.failure ?? new Error(unavailable);
  }

  async function onDeparture(run: OperationalRun, expectedVersion: string) {
    const key = JSON.stringify(["departure", run.id, expectedVersion]);
    const outcome = await mutate(async () => {
      await api.depart(storeId, { runId: run.id, expectedVersion, requestId: requestId(key) });
      return true;
    }, current => run.orderIds.every(id => current.board?.orders.some(row =>
      row.order.id === id && row.order.status === "out_for_delivery")) ? true : undefined);
    if (outcome.confirmed) requests.current.delete(key);
    return outcome.confirmed;
  }

  async function onReschedule(row: OperationalBoardOrder, slotId: string) {
    const key = JSON.stringify(["reschedule", row.order.id, row.order.revision, slotId]);
    metadataVersion.current += 1;
    const outcome = await mutate(() => api.reschedule(storeId, row.order.id, {
      slotId, expectedRevision: row.order.revision, requestId: requestId(key)
    }), current => {
      const order = current.board?.orders.find(item => item.order.id === row.order.id)?.order;
      return order?.fulfillmentWindow?.slotId === slotId ? order : undefined;
    });
    if (outcome.confirmed) requests.current.delete(key);
    return outcome.confirmed;
  }

  async function save(patch: OperationalSettingsPatch) {
    const observed = (current: Snapshot) => {
      const setup = current.setup;
      return setup && (Object.keys(patch) as (keyof OperationalSettings)[]).every(field =>
        sameStoreValue(setup.settings[field], patch[field]?.value)) ? setup : undefined;
    };
    const outcome = await mutate(() => api.saveSettings(storeId, patch), observed);
    if (!outcome.confirmed) return null;
    if (!observed(aboard.current)) {
      report("Le regole sono cambiate. Verifica le modifiche prima di salvarle di nuovo.", "error");
      return null;
    }
    report("Configurazione salvata.", "success");
    return outcome.value ?? null;
  }

  const content = <>
    {loading && <p className={styles.feedback} role="status">Caricamento…</p>}
    {problem && <div className={styles.feedback} role="alert">
      <p>{problem}</p>
      <button type="button" disabled={pending} onClick={() => void refresh({ metadata: true })}>{embedded ? "Riprova" : "Aggiorna ordini"}</button>
    </div>}
    {feedback && <p className={styles.feedback} role="status">{feedback}</p>}
    {rules && data.setup && <OperationalRules setup={data.setup} busy={pending} canWrite={!problem}
      boardHref={embedded ? undefined : operationalBoardHref(storeId)} onSave={save} />}
    {!rules && data.board && <OperationalBoardView storeId={storeId} board={data.board} departmentsFromBoard={data.setup?.settings.departments ?? []}
      composer={data.catalog && { api, store: data.catalog, surface: "board", disabled: pending || !!problem, onCreated: () => void refresh({ metadata: true }) }}
      rulesHref={operationalBoardHref(storeId, true)} slots={data.catalog?.slots ?? []}
      busy={pending} canWrite={!problem} dispatchApi={dispatchApi} dispatchVersion={dispatchVersion}
      onWork={onWork} onAction={onAction} onDeparture={onDeparture} onReschedule={onReschedule} message={problem || feedback} />}
  </>;
  if (embedded) return content;

  const ordersHref = adminHref("orders", false, storeId);
  return <>
    {superadmin && <aside className={shellStyles.platformContext} aria-label="Contesto super admin">
      <strong>{data.catalog ? `Pizzeria: ${data.catalog.name}` : "Pizzeria"}</strong>
      <a href="/piattaforma">Torna alla dashboard PizzaOS</a>
    </aside>}
    <header className={`${shellStyles.platformContext} ${styles.context}`}>
      <h1>Visualizzazione Operativa</h1>
      <a href={ordersHref}>Torna alla dashboard PizzaOS</a>
    </header>
    <main>{content}</main>
  </>;
}
