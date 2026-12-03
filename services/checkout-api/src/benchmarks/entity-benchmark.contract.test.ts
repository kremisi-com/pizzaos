// @vitest-environment node
import { Pool } from 'pg';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { entityBenchmarkProfiles, runEntityBenchmark, type EntityBenchmarkOptions } from './entity-benchmark';

const databaseUrl = process.env.PIZZAOS_TEST_DATABASE_URL
  ?? 'postgresql://postgres:postgres@127.0.0.1:55438/pizzaos_individual_test';
const target = new URL(databaseUrl);
if (!['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname) || target.pathname !== '/pizzaos_individual_test') {
  throw new Error('Test consentiti solo su PostgreSQL loopback, database pizzaos_individual_test');
}
afterEach(() => { vi.restoreAllMocks(); });
const profile = { id: 'baseline', stores: 2, sessions: 20, writesPerSecond: 4, hotStoreWritesPerSecond: 2 };

describe('contratto pubblico del benchmark per entità', () => {
  it('espone baseline e obiettivo riproducibili senza presentare identità server come browser', () => {
    expect(entityBenchmarkProfiles).toEqual([
      profile, { id: 'target100', stores: 100, sessions: 1000, writesPerSecond: 20, hotStoreWritesPerSecond: 5 },
    ]);
  });

  for (const url of [
    'https://localhost/pizzaos_individual_test', 'postgres://remote.invalid/pizzaos_individual_test',
    'postgres://127.0.0.2/pizzaos_individual_test', 'postgres://localhost/pizzaos_test',
    'postgres://localhost/postgres', 'not-a-url',
  ]) {
    it(`rifiuta URL fuori dal contratto prima della connessione: ${url}`, async () => {
      const connect = vi.spyOn(Pool.prototype, 'connect').mockImplementation(() => { throw new Error('Connessione vietata per input invalido'); });
      await expect(runEntityBenchmark(url)).rejects.toThrow(); expect(connect).not.toHaveBeenCalled();
    });
  }
  const invalid: EntityBenchmarkOptions[] = [
    { profiles: [] }, { profiles: [{ ...profile, id: '' }] }, { profiles: [{ ...profile, stores: 1 }] },
    { profiles: [{ ...profile, stores: 101 }] }, { profiles: [{ ...profile, sessions: 19 }] },
    { profiles: [{ ...profile, sessions: 1001 }] }, { profiles: [{ ...profile, writesPerSecond: 0 }] },
    { profiles: [{ ...profile, writesPerSecond: 101 }] }, { profiles: [{ ...profile, writesPerSecond: 2.5 }] },
    { profiles: [{ ...profile, hotStoreWritesPerSecond: 0 }] }, { profiles: [{ ...profile, hotStoreWritesPerSecond: 5 }] },
    { historyMultipliers: [0] }, { historyMultipliers: [21] }, { historyMultipliers: [1, 1] }, { historyMultipliers: [1.5] },
    { durationSeconds: 0 }, { durationSeconds: 0.09 }, { durationSeconds: 121 }, { durationSeconds: Number.NaN },
    { durationSeconds: Infinity }, { poolSize: 1 }, { poolSize: 101 }, { poolSize: 2.5 },
  ];
  for (const [index, options] of invalid.entries()) {
    it(`rifiuta opzioni invalide prima della connessione ${index + 1}`, async () => {
      const connect = vi.spyOn(Pool.prototype, 'connect').mockImplementation(() => { throw new Error('Connessione vietata per input invalido'); });
      await expect(runEntityBenchmark(databaseUrl, options)).rejects.toThrow(); expect(connect).not.toHaveBeenCalled();
    });
  }

  it('prova concorrenza reale e misura una finestra ridotta contando tutto il carico offerto', async () => {
    const report = await runEntityBenchmark(databaseUrl, { profiles: [profile], historyMultipliers: [1], durationSeconds: 0.1, poolSize: 2 });
    expect(report).toMatchObject({ model: 'entities', certified: false });
    expect(report.revision).toMatch(/^[a-f0-9]{40}$/); expect(typeof report.dirty).toBe('boolean');
    expect(report.node).toContain('24.'); expect(report.postgres).toContain('18.');
    expect(report.probes.sameStore.committedWhilePeerPaused).toBe(true);
    expect(report.probes.differentStores.committedWhilePeerPaused).toBe(true);
    expect(report.probes.sameEntity.blockedUntilRelease).toBe(true);
    expect(report.probes.maximumConcurrentTransactions).toBeGreaterThanOrEqual(2);
    expect(report.runs).toHaveLength(1); const run = report.runs[0]!;
    expect(run.profile).toEqual(profile); expect(run.historyMultiplier).toBe(1);
    expect(run.history).toEqual({ orders: 1000, groups: 100, emails: 5000 });
    expect(Object.values(run.identityCounts).reduce((sum, count) => sum + count, 0)).toBe(profile.sessions);
    for (const role of ['operator', 'rider', 'customer', 'guest'] as const) expect(run.identityCounts[role]).toBeGreaterThan(0);
    expect(run.reads.started).toBe(run.reads.completed + run.reads.failed);
    expect(run.reads.started).toBeGreaterThan(0);
    expect(run.writes.offered).toBe(Math.max(1, Math.ceil(0.1 * profile.writesPerSecond)));
    expect(run.writes.started).toBe(run.writes.offered);
    expect(run.writes.started).toBe(run.writes.completed + run.writes.failed);
    expect(run.writes.completedOfferedLoad).toBe(run.writes.completed === run.writes.offered && run.writes.failed === 0);
    expect(run.writes.elapsedMs).toBeGreaterThan(0); expect(run.writes.throughputPerSecond).toBeGreaterThanOrEqual(0);
    expect(run.writes.maximumInFlight).toBeGreaterThanOrEqual(1);
    for (const name of ['business.checkout', 'business.read', 'business.note', 'scheduler.lag',
      'repository.acquireConnection', 'repository.resourcesLockSql', 'repository.sqlClient', 'repository.serializationCpu',
      'repository.cloneCpu', 'repository.domain', 'repository.admission', 'repository.realtime', 'repository.commitSql']) {
      expect(Object.keys(run.timings)).toContain(name);
    }
    for (const partition of ['initialBurst', 'duringWrites', 'checkout']) {
      expect(run.timings[`repository.acquireConnection.${partition}`]?.count).toBeGreaterThan(0);
    }
    for (const [phase, distribution] of Object.entries(run.timings)) {
      if (!phase.startsWith('repository.') || /\.(initialBurst|duringWrites|checkout|targetNote)$/.test(phase)) continue;
      const partitionCount = ['initialBurst', 'duringWrites', 'checkout', 'targetNote']
        .reduce((sum, partition) => sum + (run.timings[`${phase}.${partition}`]?.count ?? 0), 0);
      expect(partitionCount).toBeLessThanOrEqual(distribution.count);
    }
    for (const distribution of Object.values(run.timings)) {
      expect(Number.isInteger(distribution.count)).toBe(true); expect(distribution.count).toBeGreaterThanOrEqual(0);
      const values = [distribution.minMs, distribution.p50Ms, distribution.p95Ms, distribution.maxMs];
      for (const value of values) { expect(Number.isFinite(value)).toBe(true); expect(value).toBeGreaterThanOrEqual(0); }
      expect([...values].sort((a, b) => a - b)).toEqual(values);
      if (distribution.count === 0) expect(values).toEqual([0, 0, 0, 0]);
    }
    expect(run.targetNoteRows['read.orders']?.maxBatchRows).toBeLessThanOrEqual(1);
    expect(run.targetNoteRows['read.orders']?.rows).toBeLessThanOrEqual(4);
    const serialized = JSON.stringify(report);
    for (const forbidden of ['@example.test', 'postgres://', 'postgresql://', 'benchmark-guest-', 'clientSecret', 'SELECT ', 'INSERT ']) {
      expect(serialized).not.toContain(forbidden);
    }
  }, 180000);

  it('crescita dello storico conserva carico e identità e non amplia i batch della nota target', async () => {
    const report = await runEntityBenchmark(databaseUrl, {
      profiles: [profile], historyMultipliers: [1, 5], durationSeconds: 0.1, poolSize: 2,
    });
    expect(report.certified).toBe(false);
    expect(report.runs).toHaveLength(2);
    expect(report.runs.map((run) => run.historyMultiplier).sort((a, b) => a - b)).toEqual([1, 5]);
    for (const run of report.runs) {
      expect(run.profile).toEqual(profile);
      expect(run.history).toEqual({
        orders: 1000 * run.historyMultiplier, groups: 100 * run.historyMultiplier,
        emails: 5000 * run.historyMultiplier,
      });
      expect(Object.values(run.identityCounts).reduce((sum, count) => sum + count, 0)).toBe(profile.sessions);
      expect(run.writes.offered).toBe(1);
      expect(run.writes.started).toBe(run.writes.offered);
      expect(run.writes.completed + run.writes.failed).toBe(run.writes.started);
      const target = run.targetNoteRows['read.orders'];
      expect(target).toBeDefined();
      expect(target?.rows).toBeGreaterThan(0);
      expect(target?.rows).toBeLessThanOrEqual(4);
      expect(target?.maxBatchRows).toBeLessThanOrEqual(1);
    }
    expect(report.runs[0]?.identityCounts).toEqual(report.runs[1]?.identityCounts);
  }, 180000);
});
