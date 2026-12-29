import type { CustomerDocuments } from "@pizzaos/domain";
import type { Pool } from "pg";
import { z } from "zod";
import { OrderingError } from "./ordering-error";

// Bump only the affected revision when publishing a substantial change.
const revisions = { termsVersion: "1", privacyVersion: "1" };
const confirmation = z.strictObject({
  expectedCustomerId: z.string(),
  termsVersion: z.string(),
  privacyVersion: z.string(),
  termsAccepted: z.literal(true).optional(),
  privacyRead: z.literal(true).optional(),
});

export interface CustomerDocumentStore {
  read(id: string): Promise<CustomerDocuments>;
  confirm(id: string, input: unknown): Promise<CustomerDocuments>;
}

export function createCustomerDocuments(pool: Pool): CustomerDocumentStore {
  async function read(id: string): Promise<CustomerDocuments> {
    const { rows } = await pool.query<{ started: boolean; action: string | null; version: string | null }>(
      `SELECT u.customer_registration_started AS started, e.action, e.version
       FROM users u LEFT JOIN customer_document_evidence e ON e.user_id=u.id WHERE u.id=$1`, [id]);
    if (!rows.length) throw new OrderingError("unauthorized", "Accedi di nuovo per continuare.");
    return {
      ...revisions,
      registration: rows[0]!.started && (!rows.some(row => row.action === "terms_accepted") || !rows.some(row => row.action === "privacy_read")),
      termsAccepted: rows.some(row => row.action === "terms_accepted" && row.version === revisions.termsVersion),
      privacyRead: rows.some(row => row.action === "privacy_read" && row.version === revisions.privacyVersion),
    };
  }
  return {
    read,
    async confirm(id, input) {
      const parsed = confirmation.safeParse(input);
      if (!parsed.success) throw new OrderingError("invalid_input", "Controlla le dichiarazioni.");
      const value = parsed.data;
      if (value.expectedCustomerId !== id || value.termsVersion !== revisions.termsVersion || value.privacyVersion !== revisions.privacyVersion) {
        throw new OrderingError("revision_conflict", "Account o documenti cambiati. Ricarica la pagina.");
      }
      const current = await read(id);
      // Evidence is immutable. A concurrent insert can only satisfy a missing requirement.
      if ((!current.termsAccepted && !value.termsAccepted) || (!current.privacyRead && !value.privacyRead)) {
        throw new OrderingError("invalid_input", "Completa le dichiarazioni richieste.");
      }
      if (!current.termsAccepted || !current.privacyRead) {
        await pool.query(
          `INSERT INTO customer_document_evidence(user_id, action, version)
           SELECT $1, action, version FROM (VALUES
             ('terms_accepted', $2::text, $4::boolean), ('privacy_read', $3::text, $5::boolean)
           ) AS confirmations(action, version, confirmed) WHERE confirmed
           ON CONFLICT DO NOTHING`,
          [id, revisions.termsVersion, revisions.privacyVersion, !!value.termsAccepted, !!value.privacyRead]);
      }
      return read(id);
    }
  };
}

export function requireCurrentDocuments(documents: CustomerDocuments) {
  if (!documents.termsAccepted || !documents.privacyRead) {
    throw new OrderingError("documents_required", "Prima di un nuovo ordine conferma i documenti PizzaOS nel tuo profilo.");
  }
}
