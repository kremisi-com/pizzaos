import { isDeepStrictEqual } from "node:util";
import type { ManagedTarget, ReleaseEntry, ReleaseHealth, ReleaseReport, ReleaseRequest } from "@pizzaos/domain";
import type { Pool } from "pg";
import {
  callback,
  conflict,
  deny,
  observation,
  parse,
  requestSchema,
  requireKey,
  result,
  version,
  type Manifest,
  type Observation
} from "./contracts";
import type { github } from "./github";
import { getRequest, list, locked, save, update } from "./storage";

type Options = {
  pool: Pool;
  pilot: string;
  publicProduction?: boolean;
  actions: ReturnType<typeof github>;
  keys: Record<ManagedTarget | "monitor", string | undefined>;
  probe: (target: ManagedTarget) => Promise<Omit<ReleaseHealth, "sha"> & { release: string }>;
};
const active = (e: ReleaseEntry) => e.status === "pending" || e.status === "running" || e.status === "uncertain";
const age = (date: string) => Date.now() - Date.parse(date);
const claimTime = 45 * 60_000;
function compatible(row: Manifest, latest: Manifest) {
  return row.profile === latest.profile && row.schema === latest.schema;
}
function latestSha(entries: ReleaseEntry[], obs: Observation | undefined, target: ManagedTarget) {
  const done = entries.find((e) => e.target === target && e.status === "success" && e.operation !== "verify");
  if (done && (!obs || done.created > obs.date)) return done.deployments?.api?.sha;
  return obs?.deployments[target].api?.sha;
}

export function releases({ pool, pilot, actions, keys, probe, publicProduction = false }: Options) {
  const credentials = Object.values(keys);
  const ready = credentials.every((k) => k && k.length >= 40) && new Set(credentials).size === 3;
  async function health(target: ManagedTarget): Promise<ReleaseHealth> {
    try {
      const { release, ...rest } = await probe(target);
      return { ...rest, sha: release };
    } catch {
      return { sha: null, copy: false, access: null };
    }
  }
  async function peers() {
    const [sandbox, production] = await Promise.all([health("sandbox"), health("production")]);
    return { sandbox, production };
  }
  async function reconcile(entry: ReleaseEntry) {
    if (!actions || !active(entry)) return entry;
    const run = await actions.status(entry.requestId, entry.runId).catch(() => undefined);
    if (!run && age(entry.created) < (entry.status === "running" ? 3 * 3600000 : claimTime)) return entry;
    const current = await update(pool, entry.requestId, (e) => {
      if (!active(e) || (run && e.runId && e.runId !== run.id)) return e;
      if (!run)
        return e.status !== entry.status
          ? e
          : { ...e, status: e.status === "running" && e.operation !== "verify" ? "review" : "failed" };
      return {
        ...e,
        runId: run.id,
        status: run.done ? (e.status === "running" && e.operation !== "verify" ? "review" : "failed") : e.status
      };
    });
    return { ...current, steps: run?.steps };
  }
  async function read(): Promise<ReleaseReport> {
    const [targets, versions, rows, monitor] = await Promise.all([
      peers(),
      list<Manifest>(pool, "release-version"),
      list<ReleaseEntry>(pool, "release-history"),
      list<Observation>(pool, "release-monitor")
    ]);
    const entries = await Promise.all(rows.map(reconcile));
    const last = monitor[0];
    const warnings = [...(last?.warnings ?? [])];
    if (!last || age(last.date) > 60 * 60_000) warnings.push("Verifica periodica assente o non recente.");
    for (const target of ["sandbox", "production"] as const) {
      const item = targets[target];
      if (!item.sha || !item.copy)
        warnings.push(
          "Compatibilità delle copie da verificare in " + (target === "sandbox" ? "Sandbox" : "Produzione") + "."
        );
      if (!item.sha) item.sha = latestSha(entries, last, target) ?? null;
    }
    if (!targets.sandbox.access) warnings.push("Accesso dal Pilot alla Sandbox da verificare.");
    if (!targets.sandbox.downstream?.copy) warnings.push("Copia dalla Sandbox alla Produzione da verificare.");
    const enabled = !!actions && ready;
    if (!enabled) warnings.push("Credenziali di pubblicazione incomplete.");
    if (!versions.length) warnings.push("Nessuna versione Pilot verificata disponibile.");
    return {
      checked: new Date().toISOString(),
      pilot,
      targets,
      enabled,
      warnings: [...new Set(warnings)],
      entries,
      incidents: monitor.slice(0, 30).map(({ date, warnings }) => ({ date, warnings })),
      observed: last?.deployments,
      observedAt: last?.date,
      versions: versions.map((row) => ({ ...row, eligible: compatible(row, versions[0]) }))
    };
  }

  async function start(actor: string, raw: unknown) {
    const input = parse(requestSchema, raw);
    if (!actions || !ready) deny();
    const previous = await getRequest(pool, input.requestId);
    if (previous) return replay(previous, input, actor);
    const live = await health(input.target);
    const { entry, created } = await locked(pool, async (db) => {
      const existing = await getRequest(db, input.requestId);
      if (existing) return { entry: replay(existing, input, actor), created: false };
      const entries = await list<ReleaseEntry>(db, "release-history");
      if (
        entries.some(
          (e) => e.target === input.target && (active(e) || (e.status === "review" && input.operation !== "verify"))
        )
      )
        conflict();
      const last = (await list<Observation>(db, "release-monitor"))[0];
      const current = live.sha ?? (last && age(last.date) < 3600000 ? latestSha(entries, last, input.target) : null);
      if (current !== input.expectedSha) conflict();
      const versions = await list<Manifest>(db, "release-version");
      const selected = versions.find((v) => v.run === input.sourceRun);
      if (!selected || !compatible(selected, versions[0])) conflict();
      if (
        input.operation === "restore" &&
        !entries.some(
          (e) =>
            e.target === input.target &&
            e.operation !== "verify" &&
            e.sourceRun === selected.run &&
            e.status === "success" &&
            e.deployments?.api?.sha === selected.sha
        )
      )
        conflict();
      const entry: ReleaseEntry = {
        ...input,
        sourceAttempt: selected.sourceAttempt,
        actor,
        created: new Date().toISOString(),
        status: "pending"
      };
      await save(db, "release-history", entry.requestId, entry);
      return { entry, created: true };
    });
    if (!created) return entry;
    try {
      const runId = await actions.dispatch(input);
      if (runId) return await update(pool, input.requestId, (e) => (e.status === "pending" ? { ...e, runId } : e));
      return entry;
    } catch {
      return update(pool, input.requestId, (e) => (e.status === "pending" ? { ...e, status: "uncertain" } : e));
    }
  }

  async function internal(action: string, auth: string | undefined, body: unknown) {
    if (!ready) deny();
    if (action === "version" || action === "monitor") {
      requireKey(auth, keys.monitor);
      if (action === "version") {
        const record = parse(version, body);
        await locked(pool, async (db) => {
          const old = (await list<Manifest>(db, "release-version")).find((v) => v.run === record.run);
          if (
            old &&
            (old.sha !== record.sha ||
              old.sourceAttempt > record.sourceAttempt ||
              (old.sourceAttempt === record.sourceAttempt && !isDeepStrictEqual(old, record)))
          )
            conflict();
          if (!old || old.sourceAttempt < record.sourceAttempt) await save(db, "release-version", record.run, record);
        });
      } else {
        const data = parse(observation, body);
        if (Math.abs(age(data.date)) > 600000) deny();
        const { sandbox, production } = await peers();
        if (!sandbox.copy || !sandbox.access) data.warnings.push("Accesso o copia Pilot → Sandbox non verificati.");
        if (!production.copy || !sandbox.downstream?.copy)
          data.warnings.push("Compatibilità della Produzione da verificare.");
        await locked(pool, async (db) => {
          const last = (await list<Observation>(db, "release-monitor"))[0];
          if (last && last.date >= data.date) return;
          const same = last && isDeepStrictEqual(last.warnings, data.warnings);
          await save(db, "release-monitor", "latest", data);
          if (last && !same) await save(db, "release-monitor", last.date, last);
        });
      }
      return { ok: true };
    }
    const input = action === "result" ? parse(result, body) : parse(callback, body);
    requireKey(auth, keys[input.target]);
    const match = (e: ReleaseEntry) => {
      if (
        String(e.sourceAttempt) !== input.sourceAttempt ||
        e.expectedSha !== input.expectedSha ||
        e.target !== input.target ||
        e.operation !== input.operation ||
        e.sourceRun !== input.sourceRun ||
        (e.runId && e.runId !== input.runId)
      )
        deny();
    };
    if (action === "claim") {
      await update(pool, input.requestId, (e) => {
        match(e);
        if (!["pending", "uncertain"].includes(e.status) || age(e.created) > claimTime) deny();
        return { ...e, runId: input.runId, status: "running" };
      });
    } else if (action === "probe" || action === "result") {
      const e = await getRequest(pool, input.requestId);
      if (!e || e.runId !== input.runId) deny();
      match(e);
      const selected = (await list<Manifest>(pool, "release-version")).find((v) => v.run === e.sourceRun);
      if (!selected) deny();
      const expected = e.operation === "verify" ? e.expectedSha : selected.sha;
      if (action === "probe") {
        if (e.status !== "running") deny();
        const actual = await health(input.target);
        if (actual.sha !== expected || !actual.copy || (input.target === "sandbox" && !actual.access)) conflict();
        await update(pool, input.requestId, (row) => {
          match(row);
          if (row.status !== "running") conflict();
          return { ...row, probedSha: expected };
        });
      } else {
        const { deployments, outcome } = parse(result, body);
        if (
          outcome === "success" &&
          (Object.keys(deployments).length !== (input.target === "sandbox" || publicProduction ? 4 : 1) ||
            e.probedSha !== expected ||
            !deployments.api ||
            new Set(Object.values(deployments).map((d) => d.id)).size !== Object.keys(deployments).length ||
            Object.values(deployments).some((value) => value.sha !== expected))
        )
          conflict();
        const status = outcome === "uncertain" ? (e.operation === "verify" ? "failed" : "review") : outcome;
        await locked(pool, async (db) => {
          const row = await getRequest(db, input.requestId);
          if (!row) deny();
          match(row);
          if (row.status === status && isDeepStrictEqual(row.deployments, deployments)) return row;
          if (row.status !== "running") conflict();
          if (status === "success" && row.operation === "verify") {
            for (const previous of await list<ReleaseEntry>(db, "release-history")) {
              if (previous.target === row.target && previous.status === "review")
                await save(db, "release-history", previous.requestId, { ...previous, status: "resolved" });
            }
          }
          await save(db, "release-history", row.requestId, { ...row, status, deployments });
        });
      }
    } else deny();
    return { ok: true };
  }
  return { read, start, internal };
}
function replay(entry: ReleaseEntry, input: ReleaseRequest, actor: string) {
  if (
    entry.actor !== actor ||
    !isDeepStrictEqual(
      requestSchema.parse({
        requestId: entry.requestId,
        target: entry.target,
        operation: entry.operation,
        sourceRun: entry.sourceRun,
        expectedSha: entry.expectedSha,
        confirmProduction: entry.confirmProduction
      }),
      input
    )
  )
    conflict();
  return entry;
}
