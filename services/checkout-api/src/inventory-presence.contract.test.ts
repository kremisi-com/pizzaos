import { describe, expect, it } from 'vitest';
import type { OrderingRepository, OrderingState } from './ordering-contract';
import { createOrderingService } from './ordering-service';

class SmokeRepository implements OrderingRepository {
  private state: OrderingState = {
    stores: {}, memberships: [], orders: {}, idempotency: {}, events: [], cursor: 0,
  };

  async transact<T>(work: (state: OrderingState) => T | Promise<T>): Promise<T> {
    const draft = structuredClone(this.state);
    const result = await work(draft);
    this.state = draft;
    return structuredClone(result);
  }
}

describe('granular inventory and profile service capabilities', () => {
  it('exposes dedicated inventory and profile writes', () => {
    const service = createOrderingService({
      repository: new SmokeRepository(), superadminEmails: ['owner@example.test'],
      now: () => new Date('2026-12-03T18:00:00Z'),
      payments: {
        create: async ({ orderId }) => ({ id: orderId, status: 'paid' as const }),
        read: async id => ({ id, status: 'paid' as const }),
        cancel: async id => ({ id, status: 'cancelled' as const }),
        refund: async ({ intentId }) => ({ id: intentId, status: 'succeeded' as const }),
        readRefund: async id => ({ id, status: 'succeeded' as const }),
      },
    });
    expect(service).toHaveProperty('inventory.save', expect.any(Function));
    expect(service).toHaveProperty('profile.save', expect.any(Function));
  });
});
