import type { Pool, PoolClient, QueryResultRow } from "pg";
import type Stripe from "stripe";
import type {
  RestaurantBillingDetails, RestaurantBillingDetailsPatch, RestaurantBillingVat, RestaurantBillingVatChange
} from "@pizzaos/domain";
import { OrderingError } from "../ordering-service";
import { inTransaction, type RegistrationRow } from "./repository";

type LockedOwner = (connection: PoolClient) => Promise<RegistrationRow & { customer_id: string }>;

interface VatOperation extends QueryResultRow {
  request_id: string;
  expected_id: string | null;
  expected_value: string | null;
  next_value: string | null;
  status: "pending" | "confirmed" | "invalid";
}

function details(customer: Stripe.Customer): RestaurantBillingDetails {
  const address = customer.address;
  return {
    name: customer.name ?? null, email: customer.email ?? null,
    line1: address?.line1 || null, line2: address?.line2 || null, city: address?.city || null,
    state: address?.state || null, postalCode: address?.postal_code || null, country: address?.country || null
  };
}

function changed() {
  return new OrderingError("revision_conflict", "I dati di fatturazione sono cambiati. Controlla i valori prima di salvare.");
}

function vatChange(row: VatOperation): RestaurantBillingVatChange {
  return {
    requestId: row.request_id,
    expected: row.expected_id && row.expected_value ? { id: row.expected_id, value: row.expected_value } : null,
    value: row.next_value
  };
}

export function createRestaurantBillingProfile(pool: Pool, stripe: Stripe) {
  async function customer(customerId: string): Promise<Stripe.Customer> {
    const result = await stripe.customers.retrieve(customerId);
    if (result.deleted) throw new OrderingError("not_found", "Dati di fatturazione non disponibili.");
    return result;
  }

  async function vatIds(customerId: string): Promise<RestaurantBillingVat[]> {
    const ids = await stripe.customers.listTaxIds(customerId, { limit: 100 }).autoPagingToArray({ limit: 500 });
    return ids.filter(id => id.type === "eu_vat").map(({ id, value }) => ({ id, value }));
  }

  async function operation(connection: Pool | PoolClient, registrationId: string, requestId?: string) {
    const result = await connection.query<VatOperation>(`SELECT * FROM pizzaos_restaurant_billing_vat_changes
      WHERE registration_id=$1 AND (($2::text IS NULL AND status='pending') OR request_id=$2)`,
      [registrationId, requestId ?? null]);
    return result.rows[0];
  }

  return {
    async read(row: RegistrationRow & { customer_id: string }) {
      const [current, ids, pending] = await Promise.all([
        customer(row.customer_id), vatIds(row.customer_id), operation(pool, row.id)
      ]);
      return { details: details(current), vatIds: ids, ...(pending ? { pendingVat: vatChange(pending) } : {}) };
    },

    async saveDetails(lockOwner: LockedOwner, patch: RestaurantBillingDetailsPatch): Promise<RestaurantBillingDetails> {
      return inTransaction(pool, async connection => {
        const row = await lockOwner(connection);
        const previous = details(await customer(row.customer_id));
        const next = { ...previous };
        const keys = Object.keys(patch) as Array<keyof RestaurantBillingDetails>;
        for (const key of keys) {
          const change = patch[key];
          if (!change) continue;
          if (previous[key] !== change.expected && previous[key] !== change.value) throw changed();
          next[key] = change.value;
        }
        const updates = keys.filter(key => previous[key] !== next[key]);
        if (!updates.length) return previous;
        const change: Stripe.CustomerUpdateParams = {};
        if (updates.includes("name") && next.name) change.name = next.name;
        if (updates.includes("email") && next.email) change.email = next.email;
        if (updates.some(key => key !== "name" && key !== "email")) {
          change.address = {
            line1: next.line1 ?? undefined, line2: next.line2 ?? (updates.includes("line2") ? "" : undefined),
            city: next.city ?? undefined, state: next.state ?? (updates.includes("state") ? "" : undefined),
            postal_code: next.postalCode ?? undefined, country: next.country ?? undefined
          };
        }
        return details(await stripe.customers.update(row.customer_id, change));
      });
    },

    async saveVat(lockOwner: LockedOwner, input: RestaurantBillingVatChange): Promise<RestaurantBillingVat[]> {
      await inTransaction(pool, async connection => {
        const row = await lockOwner(connection);
        const recorded = await operation(connection, row.id, input.requestId);
        if (recorded) {
          if (recorded.expected_id !== (input.expected?.id ?? null)
            || recorded.expected_value !== (input.expected?.value ?? null) || recorded.next_value !== input.value) throw changed();
          return;
        }
        if (await operation(connection, row.id)) {
          throw new OrderingError("revision_conflict", "Completa la modifica della partita IVA in corso.");
        }
        if (input.expected) {
          const current = await vatIds(row.customer_id);
          if (!current.some(id => id.id === input.expected?.id && id.value === input.expected.value)) throw changed();
        }
        await connection.query(`INSERT INTO pizzaos_restaurant_billing_vat_changes
          (registration_id,request_id,expected_id,expected_value,next_value) VALUES ($1,$2,$3,$4,$5)`,
          [row.id, input.requestId, input.expected?.id ?? null, input.expected?.value ?? null, input.value]);
      });

      const result = await inTransaction(pool, async connection => {
        const row = await lockOwner(connection);
        const recorded = await operation(connection, row.id, input.requestId);
        if (!recorded) throw changed();
        if (recorded.status === "invalid") return null;
        const current = await vatIds(row.customer_id);
        if (recorded.status === "confirmed") return current;
        const previous = current.find(id => id.id === recorded.expected_id && id.value === recorded.expected_value);
        let replacement = current.find(id => id.value === recorded.next_value);
        if (recorded.next_value && !replacement) {
          try {
            const created = await stripe.customers.createTaxId(row.customer_id, { type: "eu_vat", value: recorded.next_value },
              { idempotencyKey: `pizzaos-billing-vat:${row.id}:${input.requestId}` });
            replacement = { id: created.id, value: created.value };
          } catch (error) {
            if (!error || typeof error !== "object" || !("type" in error) || error.type !== "StripeInvalidRequestError"
              || !("statusCode" in error) || error.statusCode !== 400) throw error;
            await connection.query(`UPDATE pizzaos_restaurant_billing_vat_changes SET status='invalid'
              WHERE registration_id=$1 AND request_id=$2`, [row.id, input.requestId]);
            return null;
          }
        }
        if (previous && previous.id !== replacement?.id) {
          await stripe.customers.deleteTaxId(row.customer_id, previous.id);
        }
        const confirmed = await vatIds(row.customer_id);
        if ((replacement && !confirmed.some(id => id.id === replacement.id))
          || (previous && previous.id !== replacement?.id && confirmed.some(id => id.id === previous.id))) {
          throw new OrderingError("service_unavailable", "Modifica della partita IVA in verifica.");
        }
        await connection.query(`UPDATE pizzaos_restaurant_billing_vat_changes SET status='confirmed'
          WHERE registration_id=$1 AND request_id=$2`, [row.id, input.requestId]);
        return confirmed;
      });
      if (!result) throw new OrderingError("invalid_input", "Controlla la partita IVA.");
      return result;
    }
  };
}
