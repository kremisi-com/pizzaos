import type { CustomerContact, IndividualActor, PhoneVerificationChannel } from "@pizzaos/domain";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Pool } from "pg";
import type { OrderingService } from "./ordering-contract";
import { OrderingError } from "./ordering-service";
import { consumePhoneVerification, normalizePhone } from "./phone-verification";

export interface CustomerContactRepository {
  get(customerId: string, storeId?: string): Promise<CustomerContact | null>;
  save(customerId: string, contact: CustomerContact, expectedPhone?: string, verificationId?: string): Promise<CustomerContact>;
}

export function createPostgresCustomerContacts(pool: Pool, options: { environment: "test" | "production"; availableChannels?: (storeId?: string) => Promise<PhoneVerificationChannel[]>; now?: () => Date }): CustomerContactRepository {
  async function enrich(value: CustomerContact, storeId?: string): Promise<CustomerContact> {
    return options.availableChannels ? { ...value, availableChannels: await options.availableChannels(storeId) } : value;
  }
  return {
    async get(customerId, storeId) {
      const result = await pool.query<CustomerContact>('SELECT phone,verification_status AS "verificationStatus" FROM customer_ordering_contacts WHERE customer_id = $1', [customerId]);
      return result.rows[0] ? enrich(result.rows[0], storeId) : options.availableChannels ? enrich({ phone: "", verificationStatus: "missing" }, storeId) : null;
    },
    async save(customerId, contact, expectedPhone, verificationId) {
      const connection = await pool.connect();
      try {
        await connection.query("BEGIN");
        await connection.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [`customer-profile:${customerId}`]);
        const saved = (await connection.query<CustomerContact>('SELECT phone,verification_status AS "verificationStatus" FROM customer_ordering_contacts WHERE customer_id=$1', [customerId])).rows[0];
        const current = saved?.phone ?? "";
        const normalized = current === contact.phone ? current : normalizePhone(contact.phone);
        if (expectedPhone !== undefined && current !== expectedPhone && current !== normalized) throw new OrderingError("revision_conflict", "Il telefono è cambiato altrove. Le tue modifiche sono conservate.");
        if (current === normalized) { await connection.query("COMMIT"); return enrich(saved ?? { phone: current, verificationStatus: "missing" }); }
        if (expectedPhone === undefined) throw new OrderingError("invalid_input", "Rileggi il contatto prima di verificare il nuovo numero.");
        await consumePhoneVerification(connection, customerId, expectedPhone, normalized, options.environment, verificationId, options.now?.());
        const result = await connection.query<CustomerContact>(`INSERT INTO customer_ordering_contacts (customer_id, phone, verification_status) VALUES ($1, $2, 'verified')
          ON CONFLICT (customer_id) DO UPDATE SET phone = EXCLUDED.phone, verification_status='verified' RETURNING phone,verification_status AS "verificationStatus"`, [customerId, normalized]);
        await connection.query("INSERT INTO realtime_revisions(scope_kind,scope_id,topic,value_hash) VALUES('customer',$1,'access','customer-contact') ON CONFLICT(scope_kind,scope_id,topic) DO UPDATE SET revision=realtime_revisions.revision+1,value_hash='customer-contact'", [customerId]);
        await connection.query("COMMIT"); return enrich(result.rows[0]!);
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
  app.get<{ Querystring: { storeId?: string } }>(path, async (request, reply) => {
    reply.header("cache-control", "no-store");
    const { actor, contacts } = await access(request);
    const saved = request.query.storeId === undefined ? await contacts.get(actor.id) : await contacts.get(actor.id, request.query.storeId);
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
    if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some(key => key !== "phone" && key !== "expectedPhone" && key !== "verificationId")
      || !("phone" in body) || typeof body.phone !== "string" || !body.phone.trim() || body.phone.trim().length > 100) {
      throw new OrderingError("invalid_input", "Inserisci un telefono da 1 a 100 caratteri.");
    }
    const verificationId = "verificationId" in body ? body.verificationId : undefined;
    if (verificationId !== undefined && (typeof verificationId !== "string" || verificationId.length > 200)) throw new OrderingError("invalid_input", "Verifica telefono non valida.");
    if ("expectedPhone" in body) {
      if (typeof body.expectedPhone !== "string" || body.expectedPhone.length > 100) throw new OrderingError("invalid_input", "Telefono atteso non valido.");
      return verificationId === undefined ? contacts.save(actor.id, { phone: body.phone.trim() }, body.expectedPhone) : contacts.save(actor.id, { phone: body.phone.trim() }, body.expectedPhone, verificationId);
    }
    return contacts.save(actor.id, { phone: body.phone.trim() });
  });
}
