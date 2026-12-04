import type { CustomerContact, IndividualActor } from "@pizzaos/domain";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Pool } from "pg";
import type { OrderingService } from "./ordering-contract";
import { OrderingError } from "./ordering-service";

export interface CustomerContactRepository {
  get(customerId: string): Promise<CustomerContact | null>;
  save(customerId: string, contact: CustomerContact, expectedPhone?: string): Promise<CustomerContact>;
}

export function createPostgresCustomerContacts(pool: Pool): CustomerContactRepository {
  return {
    async get(customerId) {
      const result = await pool.query<CustomerContact>("SELECT phone FROM customer_ordering_contacts WHERE customer_id = $1", [customerId]);
      return result.rows[0] ?? null;
    },
    async save(customerId, contact, expectedPhone) {
      const connection = await pool.connect();
      try {
        await connection.query("BEGIN");
        await connection.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [`customer-profile:${customerId}`]);
        const current = (await connection.query<CustomerContact>("SELECT phone FROM customer_ordering_contacts WHERE customer_id=$1", [customerId])).rows[0]?.phone ?? "";
        if (expectedPhone !== undefined && current !== expectedPhone && current !== contact.phone) throw new OrderingError("revision_conflict", "Il telefono è cambiato altrove. Le tue modifiche sono conservate.");
        if (current === contact.phone) { await connection.query("COMMIT"); return { phone: current }; }
        const result = await connection.query<CustomerContact>(`INSERT INTO customer_ordering_contacts (customer_id, phone) VALUES ($1, $2)
          ON CONFLICT (customer_id) DO UPDATE SET phone = EXCLUDED.phone RETURNING phone`, [customerId, contact.phone]);
        await connection.query("INSERT INTO realtime_revisions(scope_kind,scope_id,topic,value_hash) VALUES('customer',$1,'access','customer-contact') ON CONFLICT(scope_kind,scope_id,topic) DO UPDATE SET revision=realtime_revisions.revision+1,value_hash='customer-contact'", [customerId]);
        await connection.query("COMMIT"); return result.rows[0];
      } catch (error) { await connection.query("ROLLBACK"); throw error; } finally { connection.release(); }
    }
  };
}

export function registerCustomerContactRoutes(app: FastifyInstance, options: {
  authenticate(request: FastifyRequest): Promise<IndividualActor | null>;
  service: OrderingService;
  customerContacts?: CustomerContactRepository;
}) {
  const path = "/v1/pilot/customer-contact";
  async function access(request: FastifyRequest) {
    const actor = await options.authenticate(request);
    if (!actor) throw new OrderingError("unauthorized", "Accedi per gestire il telefono.");
    if (!options.customerContacts) throw new OrderingError("service_unavailable", "Profilo temporaneamente non disponibile.");
    return { actor, contacts: options.customerContacts };
  }
  app.get(path, async (request, reply) => {
    reply.header("cache-control", "no-store");
    const { actor, contacts } = await access(request);
    const saved = await contacts.get(actor.id);
    if (saved) return saved;
    const orders = await options.service.orders(actor);
    const latest = orders.filter(order => order.customerId === actor.id && order.contact.phone.trim())
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt))[0];
    return { phone: latest?.contact.phone.trim() ?? "" };
  });
  app.put<{ Body: unknown }>(path, { bodyLimit: 4096 }, async (request, reply) => {
    reply.header("cache-control", "no-store");
    const { actor, contacts } = await access(request);
    const body = request.body;
    if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some(key => key !== "phone" && key !== "expectedPhone")
      || !("phone" in body) || typeof body.phone !== "string" || !body.phone.trim() || body.phone.trim().length > 100) {
      throw new OrderingError("invalid_input", "Inserisci un telefono da 1 a 100 caratteri.");
    }
    if ("expectedPhone" in body) {
      if (typeof body.expectedPhone !== "string" || body.expectedPhone.length > 100) throw new OrderingError("invalid_input", "Telefono atteso non valido.");
      return contacts.save(actor.id, { phone: body.phone.trim() }, body.expectedPhone);
    }
    return contacts.save(actor.id, { phone: body.phone.trim() });
  });
}
