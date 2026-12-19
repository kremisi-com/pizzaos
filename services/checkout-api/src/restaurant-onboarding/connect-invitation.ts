import { createHash, randomUUID } from "node:crypto";
import type { Pool } from "pg";
import type { RestaurantStoreOverview } from "@pizzaos/domain";
import { EmailNotSubmittedError, type OperationalEmailOptions } from "../operational-emails";
import { OrderingError } from "../ordering-service";
import { inTransaction, registrationBy, type RegistrationRow } from "./repository";

function fingerprint(...values: string[]) {
  return createHash("sha256").update(JSON.stringify(values)).digest("hex");
}

function recipient(row: RegistrationRow) {
  return fingerprint(row.id, row.store_id, row.owner_id, row.owner_email);
}

export function invitationView(row: RegistrationRow): RestaurantStoreOverview["connectInvitation"] {
  if (!row.provisioned || !row.owner_id || !row.owner_email) return;
  const owner = recipient(row);
  const prior = row.connect_invitation;
  const status = prior?.recipient === owner ? prior.status : null;
  return { status, attemptId: status && prior ? prior.id : null, revision: fingerprint(owner, row.connect_status, prior?.id ?? "", status ?? "") };
}

export async function inviteToConnect(pool: Pool, storeId: string, expectedRevision: string,
  adminOrigin: string | undefined, email: OperationalEmailOptions | undefined) {
  if (!adminOrigin) throw new OrderingError("service_unavailable", "Invio non riuscito");
  const id = randomUUID();
  const row = await inTransaction(pool, async connection => {
    const registration = await registrationBy(connection, "store_id", storeId);
    const current = registration && invitationView(registration);
    if (!registration || !current || current.revision !== expectedRevision || current.status === "uncertain"
      || registration.connect_ready || !["not_connected", "action_required", "restricted"].includes(registration.connect_status)) {
      throw new OrderingError("revision_conflict", "Invio non riuscito");
    }
    // Reserve before SMTP. A lost acknowledgement must never trigger another send.
    await connection.query("UPDATE pizzaos_restaurant_onboarding SET connect_invitation=$2 WHERE id=$1",
      [registration.id, { id, recipient: recipient(registration), status: "uncertain" }]);
    return registration;
  });
  let status: "failed" | "sent" | "uncertain" = "failed";
  try {
    if (email?.sender && email.from && await email.allowRecipient?.(row.owner_email)) {
      const name = row.details.restaurantName.replace(/[\r\n]+/g, " ");
      const link = new URL("/operazioni/integrazioni", adminOrigin);
      link.searchParams.set("sede", storeId);
      status = "uncertain";
      await email.sender.send({
        from: email.from, to: row.owner_email, messageId: `<connect-${id}@pizzaos.app>`,
        subject: `Configura Stripe per ${name}`,
        text: `Accedi a PizzaOS come titolare di ${name} per aprire un conto Stripe o collegare quello che hai già. Se hai già iniziato, puoi riprendere da qui.\n\n${link.href}`
      });
      status = "sent";
    }
  } catch (error) {
    if (error instanceof EmailNotSubmittedError) status = "failed";
  }
  if (status !== "uncertain") {
    await pool.query(`UPDATE pizzaos_restaurant_onboarding
      SET connect_invitation=jsonb_set(connect_invitation,'{status}',to_jsonb($3::text))
      WHERE id=$1 AND connect_invitation->>'id'=$2`, [row.id, id, status]);
  }
  return { status };
}
