// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  compareOrderingSnapshot, decomposeOrderingSnapshot, restoreOrderingSnapshot,
} from './ordering-snapshot-conversion';

const minimal = () => ({ stores: {}, orders: {}, memberships: [], idempotency: {} });
function complete() {
  return {
    stores: {
      A: { name: 'Sede A', marker: 'STORE_CONFIG_A', ingredients: [
        { id: 'flour', marker: 'INGREDIENT_A_FLOUR', available: 0 },
        { id: 'cheese', marker: 'INGREDIENT_A_CHEESE', available: null },
      ] },
      B: { name: 'Sede B', marker: 'STORE_CONFIG_B', ingredients: [] },
    },
    memberships: [{ storeId: 'A', email: 'operator@example.test' }],
    orders: {
      first: { id: 'first', storeId: 'A', customerId: 'customer-a', status: 'completed', marker: 'ORDER_FIRST',
        quote: { totalCents: 1101, lines: [{ name: 'Nome fotografato', priceCents: 1101, recipe: { flour: 2 } }] },
        cart: { notes: 'Senza modifiche', lines: [{ quantity: 1 }] },
        payment: { providerIntentId: 'pi_original', attempt: 2, refundedCents: 1 },
        slotId: 'original-slot', additions: [{ id: 'add1', marker: 'ADDITION_FIRST', totalCents: 101,
          quote: { originalName: 'Aggiunta fotografata' }, refundId: 're_add', originalRequest: { key: 'original-key' } }],
      },
      second: { id: 'second', storeId: 'B', marker: 'ORDER_SECOND', additions: [], totalCents: 0 },
    },
    idempotency: { request: { hash: 'original-hash', orderId: 'first' } },
    events: [{ cursor: 9, topic: 'legacy', value: null }], cursor: 9,
    menuDrafts: { A: { revision: 3, drafts: [] } }, foodPreferences: { 'customer-a': { values: [] } },
    groupReservations: { reserved: { storeId: 'A', recipe: { flour: 2 }, unknownRecipe: null } },
    protectedOrderCalendars: { A: { '2026-12-01': [{ id: 'original-slot', capacity: 0 }] } },
    providerCancellationConfirmations: { pi_cancelled: true },
    groupPaymentNotifications: [{ id: 'notification', amountCents: 1101, attempt: 2, status: 'refund_failed' }],
    orderPush: { subscriptions: [{ id: 'sub', endpoint: 'https://example.test/push' }],
      messages: [{ id: 'push', status: 'claimed', claim: 'claim-original', leaseUntil: '2026-12-02T10:00:00Z' }] },
    reservations: { original: { storeId: 'A', recipe: { flour: 2 }, expiresAt: null, status: 'unknown' } },
    groupAdditionRefundRequests: { request: { providerIntentId: 'pi_original', refundId: 're_original', attempt: 3, amountCents: 101 } },
    groupCheckouts: { checkout: { groupId: 'group', quote: { totalCents: 1101 }, cart: { notes: 'cart originale' }, key: 'checkout-key' } },
    additionIdempotency: { addition: { key: 'addition-key', request: { amountCents: 101 }, result: null } },
    groups: { group: { id: 'group', storeId: 'A', marker: 'GROUP_CONFIG',
      participants: [{ id: 'p1', marker: 'PARTICIPANT_FIRST', financedCents: 1000, allocations: [{ orderId: 'first', amountCents: 1000 }] },
        { id: 'p2', marker: 'PARTICIPANT_SECOND', financedCents: 101 }],
      payments: [{ id: 'payment1', marker: 'GROUP_PAYMENT_FIRST', providerIntentId: 'pi_group', refundId: 're_group', attempt: 4, amountCents: 1101 }],
    } },
    groupContexts: { context: { groupId: 'group', prepaidCents: 1101, lockedLines: [{ recipe: { flour: 2 } }] } },
    groupLimits: { group: [0, 3, 5] }, groupJoins: { join: { groupId: 'group', participantId: 'p1' } },
    groupTransfers: { transfer: { from: 'p1', to: 'p2', amountCents: 101, request: { key: 'transfer-original' } } },
    groupTransitions: { transition: { key: 'transition-original', result: { status: 'closed' } } },
    groupRefundRequests: { refund: { providerIntentId: 'pi_group', refundId: 're_group', attempt: 5, amountCents: 1 } },
    promotions: { programs: { program: { budgetCents: 1001 } }, coupons: { A: [{ id: 'coupon' }] },
      terms: { original: { discountCents: 1, title: 'Termini fotografati' } }, movements: [{ amountCents: -1, orderId: 'first' }] },
    operationalEmails: { messages: [{ id: 'email', claim: 'email-claim', leaseUntil: null, attempt: 2 }], revisions: { A: 9 }, sequence: 10 },
    analytics: { entries: { original: { totalCents: 1101, correctionCents: -1 } } },
    delivery: { riders: { rider: { active: true } }, assignments: { first: { riderId: 'rider' } }, issues: { issue: { orderId: 'first', resolution: null } } },
  };
}
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
function reordered(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(reordered);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).reverse().map(([key, item]) => [key, reordered(item)]));
  }
  return value;
}
function expectMismatch(source: unknown, entities: ReturnType<typeof decomposeOrderingSnapshot>) {
  try { expect(compareOrderingSnapshot(source, entities).matches).toBe(false); }
  catch (error) { expect(error).toMatchObject({ code: 'invalid_snapshot_entities' }); }
}

describe('contratto indipendente della conversione snapshot', () => {
  it('ricompone integralmente tutte le 28 proprietà e i dettagli economici privati', () => {
    const snapshot = complete(); expect(Object.keys(snapshot)).toHaveLength(28);
    const entities = decomposeOrderingSnapshot(snapshot);
    expect(restoreOrderingSnapshot(entities)).toEqual(snapshot);
    expect(restoreOrderingSnapshot([...entities].reverse())).toEqual(snapshot);
    const comparison = compareOrderingSnapshot(snapshot, entities);
    expect(comparison.matches).toBe(true);
    expect(comparison.sourceHash).toMatch(/^[a-f0-9]{64}$/);
    expect(comparison.restoredHash).toBe(comparison.sourceHash);
    expect(comparison.records).toBe(entities.length);
    const counts: Record<string, number> = {};
    for (const entity of entities) counts[entity.ref.namespace] = (counts[entity.ref.namespace] ?? 0) + 1;
    expect(comparison.namespaces).toEqual(counts);
  });

  it('conserva assenza opzionale, null, zero, contenitori vuoti, Unicode e ordine array', () => {
    const snapshot = { ...minimal(), orders: { 'ordine-🍕': { storeId: 'A', optional: null, totalCents: 0,
      notes: 'È già pronto 🍕', emptyObject: {}, emptyArray: [], sequence: [3, null, 0, 'ultimo'] } } };
    expect(restoreOrderingSnapshot(decomposeOrderingSnapshot(snapshot))).toEqual(snapshot);
    expect(restoreOrderingSnapshot(decomposeOrderingSnapshot(minimal()))).toEqual(minimal());
    const legacy = { ...minimal(), events: [], cursor: 0 };
    expect(restoreOrderingSnapshot(decomposeOrderingSnapshot(legacy))).toEqual(legacy);
  });

  it('produce gli stessi record e hash a prescindere dall’ordine delle chiavi oggetto', () => {
    const source = complete(); const entities = decomposeOrderingSnapshot(source);
    expect(decomposeOrderingSnapshot(reordered(source))).toEqual(entities);
    expect(compareOrderingSnapshot(reordered(source), entities).sourceHash)
      .toBe(compareOrderingSnapshot(source, entities).sourceHash);
  });

  it('mantiene locali configurazioni, ordini, ingredienti, aggiunte e partecipazioni/pagamenti', () => {
    const entities = decomposeOrderingSnapshot(complete());
    const markers = ['STORE_CONFIG_A', 'STORE_CONFIG_B', 'INGREDIENT_A_FLOUR', 'INGREDIENT_A_CHEESE',
      'ORDER_FIRST', 'ORDER_SECOND', 'ADDITION_FIRST', 'GROUP_CONFIG', 'PARTICIPANT_FIRST', 'PARTICIPANT_SECOND', 'GROUP_PAYMENT_FIRST'];
    const containing = markers.map((marker) => entities.filter((entity) => JSON.stringify(entity.document).includes(marker)));
    for (const records of containing) expect(records).toHaveLength(1);
    expect(new Set(containing.map((records) => JSON.stringify(records[0]?.ref))).size).toBe(markers.length);
    const dimensions = (marker: string) => entities.find((entity) => JSON.stringify(entity.document).includes(marker))?.dimensions;
    expect(dimensions('ORDER_FIRST')).toMatchObject({ storeId: 'A', orderId: 'first' });
    expect(dimensions('ORDER_SECOND')).toMatchObject({ storeId: 'B', orderId: 'second' });
    expect(dimensions('INGREDIENT_A_FLOUR')).toMatchObject({ storeId: 'A' });
    expect(dimensions('ADDITION_FIRST')).toMatchObject({ storeId: 'A', orderId: 'first' });
    expect(dimensions('PARTICIPANT_FIRST')).toMatchObject({ storeId: 'A', groupId: 'group' });
    expect(dimensions('GROUP_PAYMENT_FIRST')).toMatchObject({ storeId: 'A', groupId: 'group' });
  });

  it('usa riferimenti unici validi anche con chiavi originali lunghe o insolite', () => {
    const unusual = ['__proto__', 'constructor', 'hasOwnProperty', '', 'x\0y', '🍕', 'x'.repeat(500)];
    const snapshot = { ...minimal(), orders: Object.fromEntries(unusual.map((key, index) => [key, { key, index, storeId: 'A' }])) };
    const entities = decomposeOrderingSnapshot(snapshot);
    expect(restoreOrderingSnapshot(entities)).toEqual(snapshot);
    expect(new Set(entities.map((entity) => JSON.stringify(entity.ref))).size).toBe(entities.length);
    for (const { ref } of entities) for (const part of [ref.namespace, ref.id]) {
      expect(typeof part).toBe('string'); expect(part.length).toBeGreaterThan(0);
      expect(part.length).toBeLessThanOrEqual(200); expect(part).not.toContain('\0');
    }
  });

  it('non condivide oggetti mutabili tra sorgente, record e snapshot ricomposto', () => {
    const snapshot = complete(); const expected = clone(snapshot);
    const entities = decomposeOrderingSnapshot(snapshot);
    snapshot.orders.first.quote.totalCents = 9999;
    expect(restoreOrderingSnapshot(entities)).toEqual(expected);
    const restored = restoreOrderingSnapshot(entities);
    restored.orders = {};
    expect(restoreOrderingSnapshot(entities)).toEqual(expected);
    const economic = entities.find((entity) => JSON.stringify(entity.document).includes('ORDER_FIRST'));
    expect(economic).toBeDefined();
    if (economic) economic.document.privateMutation = 'record-only';
    expect(snapshot).not.toHaveProperty('privateMutation');
    expect(restored).not.toHaveProperty('privateMutation');
  });

  it('rifiuta record mancanti, duplicati o estranei senza ricostruzioni parziali', () => {
    const source = complete(); const entities = decomposeOrderingSnapshot(source);
    for (let index = 0; index < entities.length; index += 1) {
      expect(() => restoreOrderingSnapshot(entities.filter((_, position) => position !== index)))
        .toThrow(expect.objectContaining({ code: 'invalid_snapshot_entities' }));
    }
    expect(() => restoreOrderingSnapshot([...entities, clone(entities[0])]))
      .toThrow(expect.objectContaining({ code: 'invalid_snapshot_entities' }));
    const foreign = { ref: { namespace: 'unrelated', id: 'foreign' }, dimensions: {}, document: {} };
    expect(() => restoreOrderingSnapshot([...entities, foreign]))
      .toThrow(expect.objectContaining({ code: 'invalid_snapshot_entities' }));
  });

  it('non certifica modifiche di un centesimo, riordini array, null→zero o campi persi', () => {
    const original = complete(); const entities = decomposeOrderingSnapshot(original);
    const oneCent = clone(original); oneCent.orders.first.quote.totalCents += 1;
    const sequence = clone(original); sequence.groups.group.participants.reverse();
    const nullToZero = { ...original, orders: { first: { value: null } } };
    const nullEntities = decomposeOrderingSnapshot(nullToZero);
    expectMismatch(oneCent, entities); expectMismatch(sequence, entities);
    expectMismatch({ ...nullToZero, orders: { first: { value: 0 } } }, nullEntities);
    const missing = clone(original); delete (missing.orders.first as Partial<typeof missing.orders.first>).cart;
    expectMismatch(missing, entities);
    const altered = clone(entities);
    const target = altered.find((entity) => JSON.stringify(entity.document).includes('ORDER_FIRST'));
    if (!target) throw new Error('Record ordine assente');
    target.document.unexpected = 'alterazione'; expectMismatch(original, altered);
  });

  it('rifiuta root sconosciute e forme dei contenitori ambigue', () => {
    const invalid = [null, [], 1, {}, { ...minimal(), unknown: {} },
      { ...minimal(), stores: [] }, { ...minimal(), orders: [] }, { ...minimal(), idempotency: [] },
      { ...minimal(), memberships: {} }, { ...minimal(), events: {} }, { ...minimal(), cursor: -1 },
      { ...minimal(), cursor: 1.5 }, { ...minimal(), stores: { A: { ingredients: {} } } },
      { ...minimal(), orders: { A: { additions: {} } } },
      { ...minimal(), groups: { A: { participants: {} } } },
      { ...minimal(), groups: { A: { participants: [], payments: {} } } },
      { ...minimal(), groupPaymentNotifications: {} }, { ...minimal(), analytics: [] },
    ];
    for (const snapshot of invalid) expect(() => decomposeOrderingSnapshot(snapshot))
      .toThrow(expect.objectContaining({ code: 'invalid_ordering_snapshot' }));
  });

  it('rifiuta nonJSON e accessor senza invocarli', () => {
    const circular: Record<string, unknown> = {}; circular.self = circular;
    let getterCalls = 0;
    const accessor = Object.defineProperty({}, 'sensitive', { enumerable: true, get() { getterCalls += 1; return 1; } });
    for (const value of [undefined, BigInt(1), () => 1, Symbol('private'), new Date(), Number.NaN, Infinity,
      circular, accessor, { [Symbol('hidden')]: 1 }]) {
      expect(() => decomposeOrderingSnapshot({ ...minimal(), orders: { original: { value } } }))
        .toThrow(expect.objectContaining({ code: 'invalid_ordering_snapshot' }));
    }
    expect(getterCalls).toBe(0);
  });

  it('conserva sequence email safe integer non negativo e rifiuta sequenze ambigue', () => {
    for (const sequence of [0, 1, Number.MAX_SAFE_INTEGER]) {
      const source = { ...minimal(), operationalEmails: { messages: [], revisions: {}, sequence } };
      expect(restoreOrderingSnapshot(decomposeOrderingSnapshot(source))).toEqual(source);
    }
    for (const sequence of [-1, 0.5, Number.MAX_SAFE_INTEGER + 1, null, '1']) {
      const source = { ...minimal(), operationalEmails: { messages: [], revisions: {}, sequence } };
      expect(() => decomposeOrderingSnapshot(source)).toThrow(expect.objectContaining({ code: 'invalid_ordering_snapshot' }));
    }
  });

  it('attribuisce la riserva aggiunta all’ordine e alla sede proprietari originali', () => {
    const source = complete();
    const snapshot = { ...source, reservations: { add1: { marker: 'ADDITION_RESERVATION_ORIGINAL', recipe: { flour: 1 } } } };
    const entities = decomposeOrderingSnapshot(snapshot);
    expect(restoreOrderingSnapshot(entities)).toEqual(snapshot);
    const reservation = entities.filter((entity) => JSON.stringify(entity.document).includes('ADDITION_RESERVATION_ORIGINAL'));
    expect(reservation).toHaveLength(1);
    expect(reservation[0]?.dimensions).toMatchObject({ orderId: 'first', storeId: 'A' });
  });

  it('campi spuri su qualsiasi documento, inclusi metadati privati, non producono confronto PASS', () => {
    const source = complete(); const original = decomposeOrderingSnapshot(source);
    for (let index = 0; index < original.length; index += 1) {
      const altered = clone(original);
      const entity = altered[index];
      if (!entity) throw new Error('Record di test assente');
      entity.document.contractUnexpectedField = { private: 'alterazione non ignorabile', amountCents: 1 };
      expectMismatch(source, altered);
    }
  });
});
