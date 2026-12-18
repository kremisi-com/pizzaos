// @vitest-environment node
import type { IndividualActor } from '@pizzaos/domain';
import { describe, expect, it, vi } from 'vitest';
import { buildOrderingApp } from './http-app';
import type { OrderingService } from './ordering-contract';

const actor: IndividualActor = { id: 'alice', email: 'alice@example.test', name: 'Alice' };
const unused = async (): Promise<never> => { throw new Error('Metodo estraneo al contratto HTTP ritirato'); };

function fixture(authenticated: boolean) {
  const events = vi.fn(async () => ({ cursor: 0, events: [] }));
  const inferred = {
    session: async () => ({ actor: authenticated ? actor : null, superadmin: false, storeIds: [] }),
    stores: async () => [], catalog: unused, quote: unused, checkout: unused, operatorQuote: unused, operatorOrder: unused, operatorContact: unused, recoverOperatorOrder: unused,
    orders: async () => [], reconcile: unused, action: unused, notes: unused,
    additionQuote: unused, additions: unused, searchStoreAddresses: async () => [],
    duplicateStore: unused, saveStore: unused, invite: async () => {}, events, tick: async () => {}, reconcileJob: unused,
  };
  const service: OrderingService = inferred;
  return {
    events,
    app: buildOrderingApp({ service, authenticate: async () => authenticated ? actor : null }),
  };
}

describe('contratto pubblico del ritiro GET /v1/pilot/events', () => {
  for (const authenticated of [false, true]) {
    describe(authenticated ? 'sessione autenticata' : 'ospite', () => {
      for (const query of [
        '', '?cursor=0', '?cursor=10&storeId=store-a&customerStoreId=store-b',
        '?cursor=not-a-number', '?cursor=-1', '?cursor=1&cursor=2',
        '?cursor=%00&storeId=', '?unexpected=value',
      ]) {
        it(`restituisce il 404 canonico anche con query ${query || 'assente'}`, async () => {
          const { app, events } = fixture(authenticated);
          try {
            const canonical = await app.inject({ method: 'GET', url: '/v1/pilot/contract-route-does-not-exist' });
            const result = await app.inject({ method: 'GET', url: `/v1/pilot/events${query}` });
            expect(canonical.statusCode).toBe(404);
            expect(result.statusCode).toBe(404);
            expect(result.headers['content-type']).toBe(canonical.headers['content-type']);
            expect(Object.keys(result.json()).sort()).toEqual(Object.keys(canonical.json()).sort());
            expect(result.json()).not.toHaveProperty('cursor');
            expect(result.json()).not.toHaveProperty('events');
            expect(events).not.toHaveBeenCalled();
          } finally { await app.close(); }
        });
      }
    });
  }
});
