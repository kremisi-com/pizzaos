import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import {
  proposalFields,
  proposalCharge,
  type IndividualActor,
  type ProposalDesk,
  type ProposalRecord,
  type ProposalView,
  type ProposalSettings,
  type SiteLeadInput,
  type ProposalUsage,
  type DeliveryResult
} from "@pizzaos/domain";
import { OrderingError } from "../ordering-error";
import { readPublishedSite } from "../site-cms";
import type { ProposalOptions } from "./proposal-options";
import { inTransaction, registrationBy, type RegistrationRow } from "./repository";
import { proposalEdition } from "./agreements";
import { adminCommand, changed, checkProfile, invalid, recipientCommand } from "./proposal-input";
import { proposalMail, receiptText, receiptCopies } from "./proposal-mail";
import { paymentsUnavailable } from "../payments-disabled";
import { verifyProposal, paymentRequest } from "./proposal-billing";

type Row = ProposalRecord & { reminder?: string; nonce?: string; binding?: { registration: string; owner: string } };
type Stored = { payload: Row; revision: number };
type Mail = "delivery" | "receiptDelivery" | "paymentDelivery";

const emptySettings: ProposalSettings = {
  account: "",
  iban: "",
  bic: "",
  instructions: "",
  alertEmail: "",
  costLimit: 0,
  spikePercent: 0,
  sharePercent: 0,
  inputPerMillion: 0,
  outputPerMillion: 0
};
const unavailable = () => new OrderingError("not_found", "Questo link non è disponibile. Chiedi un nuovo invito.");
const today = (now: Date) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome" }).format(now);
function view(p: Row): ProposalView {
  if (!p.edition) throw unavailable();
  const { id, revision, recipient, terms, profile, expiry, edition, planName, benefits, benefitCategories, proof, receiptDelivery } = p;
  return { id, revision, recipient, terms, profile, expiry, edition, planName, benefits, benefitCategories, proof, receiptDelivery };
}
async function locked(sql: PoolClient, id: string) {
  const {
    rows: [data]
  } = await sql.query<Stored>("SELECT payload,revision FROM pizzaos_proposals WHERE id=$1 FOR UPDATE", [id]);
  return data ? { ...data.payload, revision: data.revision } : undefined;
}
async function clock(sql: PoolClient): Promise<Date> {
  return (await sql.query("SELECT clock_timestamp() AS now")).rows[0].now;
}
async function persist(sql: PoolClient, p: Row) {
  const next = p.revision + 1;
  const result =
    p.revision === 0
      ? await sql.query("INSERT INTO pizzaos_proposals VALUES($1,1,$2) ON CONFLICT DO NOTHING", [p.id, p])
      : await sql.query("UPDATE pizzaos_proposals SET revision=revision+1,payload=$2 WHERE id=$1 AND revision=$3", [
          p.id,
          p,
          p.revision
        ]);
  if (!result.rowCount) changed();
  p.revision = next;
}
export async function proposalSettings(pool: Pool | PoolClient) {
  const {
    rows: [row]
  } = await pool.query<{ revision: number; payload: ProposalSettings }>(
    "SELECT * FROM pizzaos_proposals WHERE id='settings'" + ("release" in pool ? " FOR SHARE" : "")
  );
  return { settings: row?.payload ?? emptySettings, settingsRevision: row?.revision ?? 0 };
}
export async function usageHistory(pool: Pool) {
  return (
    await pool.query<ProposalUsage>(`SELECT store_id AS "storeId",action,
    to_char(sent_at AT TIME ZONE 'Europe/Rome','YYYY-MM') AS month,
    to_char(sent_at AT TIME ZONE 'Europe/Rome','YYYY-MM-DD') AS day,
    coalesce(sum(input_tokens),0)::float8 AS input,coalesce(sum(output_tokens),0)::float8 AS output,
    count(*) FILTER(WHERE total_tokens IS NULL)::int AS missing
    FROM pizzaos_ai_requests WHERE sent_at >= date_trunc('month',now() AT TIME ZONE 'Europe/Rome') AT TIME ZONE 'Europe/Rome' - interval '12 months'
    GROUP BY 1,2,3,4 ORDER BY 4 DESC`)
  ).rows;
}
export function createProposals(options: ProposalOptions) {
  const { pool, adminOrigin, proposalSecret } = options;
  function token(p: Row) {
    if (!proposalSecret || !adminOrigin || !p.nonce)
      throw new OrderingError("service_unavailable", "Inviti non configurati.");
    return (
      p.id +
      "." +
      createHmac("sha256", proposalSecret)
        .update("proposal:" + adminOrigin + ":" + p.id + ":" + p.nonce)
        .digest("base64url")
    );
  }
  function link(p: Row) {
    return adminOrigin + "/proposta#" + token(p);
  }
  async function desk(): Promise<ProposalDesk> {
    const [site, rows, registrations, leads, settings, usage] = await Promise.all([
      readPublishedSite(pool),
      pool.query<Stored>("SELECT * FROM pizzaos_proposals WHERE id NOT IN ('settings','alerts') ORDER BY id"),
      pool.query<RegistrationRow>("SELECT * FROM pizzaos_restaurant_onboarding ORDER BY created_at DESC"),
      pool.query<{ payload: SiteLeadInput }>(
        "SELECT payload FROM pizzaos_site_leads WHERE payload->>'kind'='demo' ORDER BY created_at DESC"
      ),
      proposalSettings(pool),
      usageHistory(pool)
    ]);
    const contacts: ProposalDesk["contacts"] = registrations.rows.map((r) => ({
      name: r.details.restaurantName,
      email: r.owner_email,
      storeId: r.store_id,
      profile: r.details,
      published: Boolean(r.published_at || r.adopting_existing_store)
    }));
    for (const { payload: l } of leads.rows)
      contacts.push({
        storeId: "",
        name: l.store || l.name,
        email: l.contact.includes("@") ? l.contact : "",
        published: false,
        profile: { restaurantName: l.store ?? "", phone: l.phone ?? "" }
      });
    return {
      ...settings,
      usage,
      plans: site.content.plans,
      months: site.content.trialMonths,
      contacts,
      proposals: rows.rows.map(({ payload: p, revision }) => {
        const url = p.nonce && p.state !== "revoked" ? link(p) : undefined;
        delete p.nonce;
        delete p.binding;
        delete p.reminder;
        const registration = registrations.rows.find((r) => r.store_id === p.verified?.storeId);
        if (registration) {
          p.applied = registration.commercial?.proposal?.id === p.id;
          p.canRequest = Boolean(
            p.applied &&
              registration.renews !== false &&
              !registration.subscription_id &&
              registration.period_ends_at &&
              registration.period_ends_at <= new Date()
          );
        }
        if (!p.proof && url && p.expiry < today(new Date())) p.state = "expired";
        return { ...p, revision, url };
      })
    };
  }
  async function deliver(p: Row, field: Mail, settings?: ProposalSettings) {
    const status: DeliveryResult = await (async () => {
      if (field === "delivery")
        return proposalMail(options.email, p.recipient, "La tua proposta PizzaOS", p.message + "\n\n" + link(p));
      if (field === "receiptDelivery")
        return proposalMail(
          options.email,
          p.recipient,
          "Conferma della proposta PizzaOS",
          receiptText(p, link(p)),
          receiptCopies(p)
        );
      if (!settings) return "failed";
      return paymentRequest(options, p, settings);
    })().catch(() => "failed" as const);
    await pool.query(
      `UPDATE pizzaos_proposals SET payload=jsonb_set(payload,ARRAY[$2::text],to_jsonb($3::text))
      WHERE id=$1 AND payload->>'nonce'=$4 AND payload->>$2='uncertain' AND ($2 <> 'paymentDelivery' OR payload->>'reminder'=$5)`,
      [p.id, field, status, p.nonce, p.reminder ?? null]
    );
    return status;
  }
  async function admin(actor: IndividualActor, raw: unknown) {
    options.superadmin(actor);
    const cmd = adminCommand(raw);
    if (cmd.action === "read") return desk();
    if (cmd.action === "settings") {
      if (cmd.settings.alertEmail && !options.superadminEmails.includes(cmd.settings.alertEmail.toLowerCase()))
        invalid("Scegli un indirizzo SuperAdmin.");
      const result =
        cmd.revision === 0
          ? await pool.query("INSERT INTO pizzaos_proposals VALUES('settings',1,$1) ON CONFLICT DO NOTHING", [
              cmd.settings
            ])
          : await pool.query(
              "UPDATE pizzaos_proposals SET revision=revision+1,payload=$1 WHERE id='settings' AND revision=$2",
              [cmd.settings, cmd.revision]
            );
      if (!result.rowCount) changed();
      return desk();
    }
    const site = cmd.action === "save" ? await readPublishedSite(pool) : undefined;
    const candidate = cmd.action === "save" && cmd.draft.storeId ? cmd.draft.storeId : undefined;
    const unregistered =
      candidate && !(await registrationBy(pool, "store_id", candidate))
        ? (await options.ordering?.stores(actor))?.some((row) => row.id === candidate)
        : false;
    const delivery = await inTransaction(pool, async (sql) => {
      const previous = await locked(sql, cmd.id);
      if ((previous?.revision ?? 0) !== cmd.revision) changed();
      if (cmd.action === "save") {
        if (previous && previous.state !== "draft") changed();
        const plan = site?.content.plans.find((x) => x.id === cmd.draft.terms.plan);
        if (!plan || !site) invalid();
        const rank = ["essential", "grow", "complete"];
        const included = site.content.features.filter(
          (f) => !f.upcoming && rank.indexOf(f.plan) <= rank.indexOf(plan.id)
        );
        const store = cmd.draft.storeId ? await registrationBy(sql, "store_id", cmd.draft.storeId) : undefined;
        if (
          cmd.draft.storeId &&
          (!store ? !unregistered : store.owner_email.toLowerCase() !== cmd.draft.recipient.toLowerCase())
        )
          invalid(
            "Per una sede associata usa l’email del titolare. Per un’altra email prepara una proposta senza sede."
          );
        const binding = store ? { registration: store.id, owner: store.owner_id } : undefined;
        await persist(sql, {
          binding,
          ...(!store && unregistered ? { pilot: true } : {}),
          ...cmd.draft,
          id: cmd.id,
          revision: cmd.revision,
          state: "draft",
          planName: plan.name,
          benefits: included.map((f) => f.name),
          benefitCategories: included.map((f) => f.category)
        });
        return;
      }
      if (!previous) changed();
      const p = previous;
      let field: Mail | undefined;
      const t = p.terms;
      const previousPayment = p.paymentDelivery;
      if (cmd.action === "issue") {
        if (p.proof || p.state === "revoked") changed();
        if (
          !t.monthly ||
          proposalCharge(t, 0) > 99999999 ||
          !["IVA inclusa", "IVA non applicabile"].includes(t.tax) ||
          !p.expiry ||
          p.expiry < today(await clock(sql)) ||
          (!t.start && !t.free) ||
          (t.discountMonths && (!t.discounted || t.discounted >= t.monthly))
        )
          invalid("Verifica canone, IVA, sconto e scadenza.");
        if (p.pilot) {
          if (!t.start) invalid("Scegli una decorrenza per la sede esistente.");
          if (await registrationBy(sql, "store_id", p.storeId)) changed("La sede è stata registrata. Riapri la bozza.");
        } else if (p.storeId) {
          const row = await registrationBy(sql, "store_id", p.storeId);
          if (!row) invalid("Seleziona una registrazione disponibile.");
          if (
            row.owner_email.toLowerCase() !== p.recipient.toLowerCase() ||
            p.binding?.owner !== row.owner_id ||
            p.binding.registration !== row.id
          )
            changed("La titolarità è cambiata.");
          if ((row.published_at || row.adopting_existing_store) && !t.start)
            invalid("Per una sede pubblicata scegli la decorrenza.");
        }
        p.edition = await proposalEdition(sql, actor, adminOrigin);
        p.nonce = randomUUID();
        link(p);
        p.state = "open";
        delete p.delivery;
      } else if (cmd.action === "revoke") {
        if (p.proof) changed();
        p.state = "revoked";
        delete p.nonce;
      } else if (cmd.action === "verify") {
        await verifyProposal(sql, p, cmd.storeId, actor, await clock(sql), p.binding);
      } else {
        if (cmd.action === "email") {
          if (!p.nonce || p.proof || p.expiry < today(await clock(sql))) changed();
          if (p.pilot && (await registrationBy(sql, "store_id", p.storeId))) changed();
          if (p.storeId && !p.pilot) {
            const r = await registrationBy(sql, "store_id", p.storeId);
            if (
              !r ||
              ((r.published_at || r.adopting_existing_store) && !t.start) ||
              p.binding?.registration !== r.id ||
              p.binding.owner !== r.owner_id ||
              p.recipient.toLowerCase() !== r.owner_email.toLowerCase()
            )
              changed();
          }
          field = "delivery";
        } else {
          if (!p.proof) changed();
          if (cmd.action === "payment" && options.paymentsDisabled) paymentsUnavailable();
          if (cmd.action === "payment" && !p.verified) changed("Prima verifica la sede.");
          field = cmd.action === "payment" ? "paymentDelivery" : "receiptDelivery";
        }
        if (field !== "paymentDelivery" && p[field] === "uncertain")
          changed("Invio già avviato. Verifica prima di riprovare.");
        p[field] = "uncertain";
      }
      if (!options.paymentsDisabled && (cmd.action === "payment" || (cmd.action === "verify" && t.request === "acceptance"))) {
        const r = p.verified && (await registrationBy(sql, "store_id", p.verified.storeId));
        if (
          r?.period_ends_at &&
          r.period_ends_at <= (await clock(sql)) &&
          r.commercial?.proposal?.id === p.id &&
          !r.subscription_id &&
          r.renews !== false
        ) {
          const due = r.period_ends_at.toISOString();
          if (p.reminder === due && (previousPayment === "sent" || previousPayment === "uncertain"))
            changed("Richiesta già inviata per questa rata.");
          p.reminder = due;
          field = "paymentDelivery";
          p.paymentDelivery = "uncertain";
        } else if (cmd.action === "payment") changed("Nessuna rata da richiedere per questa proposta.");
      }
      await persist(sql, p);
      return field
        ? { p, field, settings: field === "paymentDelivery" ? (await proposalSettings(sql)).settings : undefined }
        : undefined;
    });
    if (delivery) await deliver(delivery.p, delivery.field, delivery.settings);
    return desk();
  }
  async function recipient(raw: unknown) {
    const cmd = recipientCommand(raw);
    const result = await inTransaction(pool, async (sql) => {
      const p = await locked(sql, cmd.token.split(".")[0]);
      if (!p?.nonce || !p.edition || !timingSafeEqual(Buffer.from(token(p)), Buffer.from(cmd.token)))
        throw unavailable();
      if (p.expiry < today(await clock(sql))) throw unavailable();
      if (p.pilot && !p.proof && (await registrationBy(sql, "store_id", p.storeId))) throw unavailable();
      if (p.storeId && !p.proof && !p.pilot) {
        const row = await registrationBy(sql, "store_id", p.storeId);
        if (
          !row ||
          ((row.published_at || row.adopting_existing_store) && !p.terms.start) ||
          row.owner_email.toLowerCase() !== p.recipient.toLowerCase() ||
          p.binding?.owner !== row.owner_id ||
          p.binding.registration !== row.id
        )
          throw unavailable();
        if (
          cmd.action === "accept" &&
          (["firstName", "lastName", "restaurantName", "address"] as const).some((k) => p.profile[k] !== row.details[k])
        ) {
          invalid(
            "Nome, cognome, pizzeria o indirizzo non corrispondono alla sede registrata. Ricontrollali o contatta PizzaOS per aggiornare la registrazione prima di confermare."
          );
        }
      }
      if (p.proof) {
        if (cmd.action !== "read") changed("Proposta già confermata. Riapri la ricevuta.");
        return { p, notify: false };
      }
      if (cmd.action === "read") {
        if (p.state === "open") {
          p.state = "viewed";
          await persist(sql, p);
        }
      } else if (cmd.action === "patch") {
        for (const key of proposalFields) {
          const field = cmd.patch[key];
          if (!field) continue;
          if (field.expected !== p.profile[key]) changed();
          p.profile[key] = field.value;
        }
        await persist(sql, p);
      } else {
        if (cmd.revision !== p.revision) changed();
        if (p.edition.version !== (await proposalEdition(sql)).version)
          changed("I documenti sono cambiati. Richiedi una nuova proposta a PizzaOS.");
        checkProfile(p.profile);
        const now = await clock(sql);
        if (p.expiry < today(now)) throw unavailable();
        p.proof = { ...cmd.statements, acceptedAt: now.toISOString() };
        p.state = "accepted";
        p.receiptDelivery = "uncertain";
        await persist(sql, p);
        return { p, notify: true };
      }
      return { p, notify: false };
    });
    if (result.notify) {
      result.p.receiptDelivery = await deliver(result.p, "receiptDelivery");
      await Promise.all(
        options.superadminEmails.map((to) =>
          proposalMail(
            options.email,
            to,
            "Proposta PizzaOS confermata",
            "Verifica i dati e i poteri del rappresentante in " + adminOrigin + "/piattaforma/pizzerie"
          )
        )
      );
    }
    return view(result.p);
  }
  return { admin, recipient };
}
