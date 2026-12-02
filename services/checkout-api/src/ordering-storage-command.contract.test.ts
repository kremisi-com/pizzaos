// @vitest-environment node
import { Pool } from 'pg';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseOrderingStorageArguments } from './ordering-storage-command';

vi.mock('pg', () => ({ Pool: vi.fn(() => { throw new Error('Il parser non deve aprire PostgreSQL'); }) }));
const hash = 'a1'.repeat(32);
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe('contratto pubblico del parser puro storage', () => {
  it('senza argomenti seleziona soltanto preview', () => {
    expect(parseOrderingStorageArguments([])).toEqual({ operation: 'preview', writersStopped: false });
  });

  it('apply richiede hash e non attiva implicitamente il writer', () => {
    expect(parseOrderingStorageArguments(['--apply', `--expected-source-hash=${hash}`]))
      .toEqual({ operation: 'apply', expectedSourceHash: hash, writersStopped: false });
  });

  it('activate richiede hash e writers-stopped indipendentemente dall’ordine', () => {
    for (const args of [
      ['--activate', `--expected-source-hash=${hash}`, '--writers-stopped'],
      ['--writers-stopped', `--expected-source-hash=${hash}`, '--activate'],
    ]) expect(parseOrderingStorageArguments(args)).toEqual({ operation: 'activate', expectedSourceHash: hash, writersStopped: true });
  });

  const invalid = [
    ['--apply'], ['--activate'], ['--activate', `--expected-source-hash=${hash}`],
    ['--activate', '--writers-stopped'], ['--writers-stopped'],
    ['--apply', '--writers-stopped', `--expected-source-hash=${hash}`],
    ['--apply', '--activate', '--writers-stopped', `--expected-source-hash=${hash}`],
    ['--activate', '--apply', '--writers-stopped', `--expected-source-hash=${hash}`],
    ['--apply', '--apply', `--expected-source-hash=${hash}`],
    ['--activate', '--activate', '--writers-stopped', `--expected-source-hash=${hash}`],
    ['--activate', '--writers-stopped', '--writers-stopped', `--expected-source-hash=${hash}`],
    [`--expected-source-hash=${hash}`, `--expected-source-hash=${hash}`],
    ['--unknown'], ['--preview'], ['--apply=true'], ['--writers-stopped=false'],
    ['--expected-source-hash'], ['--expected-source-hash='], ['--expected-source-hash', hash],
    ['--apply', `--expected-source-hash=${'a'.repeat(63)}`],
    ['--apply', `--expected-source-hash=${'a'.repeat(65)}`],
    ['--apply', `--expected-source-hash=${'A'.repeat(64)}`],
    ['--apply', `--expected-source-hash=${'g'.repeat(64)}`],
    ['--apply', `--expected-source-hash= ${hash}`],
    ['--apply', `--expected-source-hash=${hash}\n`],
  ];
  for (const [index, args] of invalid.entries()) {
    it(`rifiuta argomenti invalidi ${index + 1} prima di aprire connessioni`, () => {
      expect(() => parseOrderingStorageArguments(args)).toThrow(expect.objectContaining({ code: 'invalid_storage_arguments' }));
      expect(Pool).not.toHaveBeenCalled();
    });
  }

  it('non legge configurazione ambiente e non richiede rete o database', () => {
    vi.stubEnv('PIZZAOS_ENVIRONMENT', 'production'); vi.stubEnv('DATABASE_URL', 'not-a-database-url');
    const fetch = vi.fn(() => { throw new Error('Il parser non deve usare la rete'); }); vi.stubGlobal('fetch', fetch);
    const args = Object.freeze(['--activate', '--writers-stopped', `--expected-source-hash=${hash}`]);
    expect(parseOrderingStorageArguments(args)).toEqual({ operation: 'activate', expectedSourceHash: hash, writersStopped: true });
    expect(args).toEqual(['--activate', '--writers-stopped', `--expected-source-hash=${hash}`]);
    expect(Pool).not.toHaveBeenCalled(); expect(fetch).not.toHaveBeenCalled();
  });
});
