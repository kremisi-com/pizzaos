import { createHash, randomUUID } from "node:crypto";
import type { CustomerMembershipPurchase, CustomerPlan, CustomerPlanInput, IndividualActor } from "@pizzaos/domain";
import type { OrderingSelection } from "../ordering-selection";
import { OrderingError } from "../ordering-service";
import { readOrdering } from "../ordering-read";
import { requireRestaurantOrderAccess } from "../restaurant-order-access";
import { recordWithdrawal, withdrawalContracts } from "./withdrawals";
import { customerMembershipKey, membershipView } from "./benefits";
import type { CustomerMembershipService, MembershipOrderingState, MembershipProviderState, MembershipServiceOptions, StoredCustomerMembership, StoredCustomerPlan } from "./contract";

const fail = (code: ConstructorParameters<typeof OrderingError>[0], message: string): never => { throw new OrderingError(code, message); };
const invalid = (): never => fail("invalid_input", "Controlla i dati del piano.");
function identity(value: unknown): asserts value is string { if (typeof value !== "string" || !value.trim() || value.length > 200 || ["__proto__", "prototype", "constructor"].includes(value)) invalid(); }
function actor(value: IndividualActor | null): IndividualActor { if (!value) return fail("unauthorized", "Accedi per gestire il piano."); identity(value.id); return value; }
function integer(value: unknown, min: number, max: number): asserts value is number { if (!Number.isSafeInteger(value) || Number(value) < min || Number(value) > max) invalid(); }
function validate(input: CustomerPlanInput): void {
  if (!input || typeof input !== "object" || Array.isArray(input)) invalid();
  const keys = ["id", "revision", "name", "priceCents", "months", "recurring", "kind", "value", "productIds", "orderLimit", "requestId"];
  if (Object.keys(input).some(key => !keys.includes(key))) invalid();
  if ((input.id === undefined) !== (input.revision === undefined)) invalid();
  if (input.id !== undefined) { identity(input.id); integer(input.revision, 0, Number.MAX_SAFE_INTEGER); }
  if (input.requestId !== undefined) identity(input.requestId);
  if (typeof input.name !== "string" || !input.name.trim() || input.name.length > 100 || typeof input.recurring !== "boolean" || !["percent", "fixed"].includes(input.kind)) invalid();
  integer(input.priceCents, 1, 100000000); integer(input.months, 1, 36); integer(input.value, 1, input.kind === "percent" ? 10000 : 100000000);
  if (input.orderLimit !== null) integer(input.orderLimit, 1, 1000000);
  if (!Array.isArray(input.productIds) || input.productIds.length > 500 || new Set(input.productIds).size !== input.productIds.length) invalid();
  input.productIds.forEach(identity);
}
function viewPlan(plan: StoredCustomerPlan): CustomerPlan {
  const { storeId: _storeId, creationRequestId: _requestId, creationInputHash: _hash, createdBy: _createdBy, publishedPlan: _published, ...result } = structuredClone(plan); void _storeId; void _requestId; void _createdBy; void _hash; void _published; return result;
}
const planInputHash = (input: CustomerPlanInput) => createHash("sha256").update(JSON.stringify([input.name.trim(), input.priceCents, input.months, input.recurring, input.kind, input.value, input.productIds, input.orderLimit])).digest("hex");
export function createCustomerMembershipService(options: MembershipServiceOptions): CustomerMembershipService {
  const now = options.now ?? (() => new Date()); const id = options.id ?? randomUUID;
  const selection = (storeId: string, operation: "plans" | "save-plan" | "publish" | "current" | "purchase" | "reconcile" | "cancel" | "memberships" | "refund", user?: IndividualActor | null, customerId?: string): OrderingSelection => ({ kind: "customer-membership", requireRegisteredCustomer: options.requireRegisteredCustomer, operation, storeId, actorId: user?.id, actorEmail: user?.email, customerId: customerId ?? user?.id, at: now().toISOString() });
  function store(state: MembershipOrderingState, storeId: string) { identity(storeId); const found = Object.hasOwn(state.stores, storeId) ? state.stores[storeId] : undefined; if (!found) return fail("not_found", "Sede non trovata."); return found; }
  function operator(state: MembershipOrderingState, user: IndividualActor | null, storeId: string) {
    const principal = actor(user); store(state, storeId);
    if (!options.superadminEmails.some(email => email.toLowerCase() === principal.email.toLowerCase()) && !state.memberships.some(item => item.storeId === storeId && item.email.toLowerCase() === principal.email.toLowerCase())) fail("forbidden", "Non hai accesso a questa sede.");
  }
  function member(state: MembershipOrderingState, customerId: string, storeId: string, membershipId?: string): StoredCustomerMembership {
    store(state, storeId); const found = state.customerMemberships?.[customerMembershipKey(customerId, storeId)];
    if (!found || membershipId !== undefined && found.id !== membershipId) return fail("not_found", "Piano cliente non trovato.");
    return found;
  }
  function forAdmin(state: MembershipOrderingState, storeId: string, membershipId: string): StoredCustomerMembership {
    const found = Object.values(state.customerMemberships ?? {}).find(item => item.storeId === storeId && item.id === membershipId);
    if (!found) return fail("not_found", "Piano cliente non trovato."); return found;
  }
  async function apply(customerId: string, storeId: string, membershipId: string, remote: MembershipProviderState, observed: StoredCustomerMembership): Promise<CustomerMembershipPurchase> {
    if (!remote || typeof remote.reference !== "string" || !remote.reference || !["pending", "active", "past_due", "expired", "refunded"].includes(remote.status)) fail("service_unavailable", "Esito del pagamento non disponibile.");
    if (remote.status === "active" && (!remote.startsAt || !remote.endsAt || !Number.isFinite(Date.parse(remote.startsAt)) || !Number.isFinite(Date.parse(remote.endsAt)) || Date.parse(remote.endsAt) <= Date.parse(remote.startsAt))) fail("service_unavailable", "Periodo del piano non confermato.");
    return options.repository.transact(state => {
      const current = member(state, customerId, storeId, membershipId);
      if (current.cancelRequestId !== observed.cancelRequestId || current.refundRequestId !== observed.refundRequestId) return { membership: membershipView(current, now()) };
      if (current.status !== "refunded" && !(current.startsAt && remote.startsAt && Date.parse(current.startsAt) > Date.parse(remote.startsAt))) {
        // A later invoice can be pending. Preserve evidence of a prior purchase through provider transitions.
        const established = current.contractEstablished ?? current.status !== "pending";
        current.contractEstablished = established || (remote.status !== "pending" && !remote.initialPaymentAbandoned);
        current.reference = remote.reference; current.status = remote.status; current.startsAt = remote.startsAt; current.endsAt = remote.endsAt;
        current.cancelAtPeriodEnd = remote.cancelAtPeriodEnd;
        if (remote.refundFailed !== undefined || remote.status === "refunded") current.refundFailed = remote.status === "refunded" ? false : remote.refundFailed;
      }
      return { membership: membershipView(current, now()), ...(remote.clientSecret && current.status !== "refunded" ? { clientSecret: remote.clientSecret, ...(remote.stripeAccount ? { stripeAccount: remote.stripeAccount } : {}) } : {}) };
    }, selection(storeId, "reconcile", null, customerId));
  }
  async function recover(current: StoredCustomerMembership): Promise<CustomerMembershipPurchase> {
    let remote: MembershipProviderState;
    if (current.cancelRequestId && !current.cancelAtPeriodEnd && current.reference && current.status !== "refunded") {
      // Stop renewal first. A pending refund is reconciled independently on the next job.
      try { remote = await options.provider.cancel(current.reference, current.cancelRequestId); }
      catch (error) {
        // A successful refund may have already cancelled the subscription at the provider.
        if (!current.refundRequestId || current.refundFailed) throw error;
        remote = await options.provider.refund(current.refundReference ?? current.reference, current.refundRequestId);
      }
    }
    else if (current.refundRequestId && !current.refundFailed && current.reference) remote = await options.provider.refund(current.refundReference ?? current.reference, current.refundRequestId);
    else if (current.reference) remote = await options.provider.read(current.reference);
    else remote = await options.provider.create({ membershipId: current.id, customerId: current.customerId, email: current.email, storeId: current.storeId, plan: current.plan, requestId: current.purchaseRequestId, ...(current.stripeAccount ? { stripeAccount: current.stripeAccount } : {}) });
    return apply(current.customerId, current.storeId, current.id, remote, current);
  }
  const service: CustomerMembershipService = {
    withdrawalStores: async (input, assignedStore) => {
      const user = actor(input);
      return readOrdering(options.repository, state => Object.values((state as MembershipOrderingState).customerMemberships ?? {})
        .filter(item => item.customerId === user.id && (assignedStore === undefined || item.storeId === assignedStore)
          && withdrawalContracts(item).length > 0)
        .map(item => item.storeId),
      { kind: "identity", operation: "withdrawal-stores", customerId: user.id, actorId: user.id, assignedStore });
    },
    withdrawals: async (input, storeId) => {
      const user = actor(input);
      return readOrdering(options.repository, state => {
        identity(storeId);
        const current = (state as MembershipOrderingState).customerMemberships?.[customerMembershipKey(user.id, storeId)];
        const contracts = current?.customerId === user.id && current.storeId === storeId ? withdrawalContracts(current) : [];
        return { actorId: user.id, name: user.name, storeId, storeName: contracts.length ? store(state, storeId).name : "", contracts: structuredClone(contracts) };
      }, selection(storeId, "current", user));
    },
    withdraw: async (input, storeId, membershipId, command) => {
      const user = actor(input);
      identity(membershipId);
      return options.repository.transact(state => {
        const current = member(state, user.id, storeId);
        if (current.customerId !== user.id || current.storeId !== storeId) return fail("not_found", "Contratto non trovato.");
        return recordWithdrawal(current, store(state, storeId).name, membershipId, command, now);
      }, selection(storeId, "current", user));
    },
    withdrawalNotices: (user, storeId) => readOrdering(options.repository, state => {
      operator(state, user, storeId);
      return Object.values((state as MembershipOrderingState).customerMemberships ?? {})
        .filter(item => item.storeId === storeId)
        .flatMap(item => withdrawalContracts(item).flatMap(({ receipt }) => receipt ? [{ ...receipt, customerId: item.customerId }] : []))
        .sort((a, b) => b.transmittedAt.localeCompare(a.transmittedAt));
    }, selection(storeId, "memberships", user)),
    plans: (user, storeId, admin = false) => readOrdering(options.repository, state => { store(state, storeId); if (admin) operator(state, user, storeId); return Object.values((state as MembershipOrderingState).customerPlans ?? {}).filter(plan => plan.storeId === storeId && (admin || plan.published || plan.publishedPlan)).map(plan => !admin && plan.publishedPlan ? structuredClone(plan.publishedPlan) : viewPlan(plan)); }, selection(storeId, "plans", user)),
    savePlan: (user, storeId, input) => options.repository.transact(state => {
      operator(state, user, storeId); validate(input); const typed = state as MembershipOrderingState; const catalog = store(state, storeId);
      if (input.productIds.some(productId => !catalog.products.some(product => product.id === productId))) invalid();
      const plans = typed.customerPlans ??= {}; const existing = input.id ? plans[input.id] : undefined;
      if (!input.id && input.requestId) {
        const replay = Object.values(plans).find(plan => plan.storeId === storeId && plan.creationRequestId === input.requestId && plan.createdBy === user?.id);
        if (replay) { if (replay.creationInputHash !== planInputHash(input)) fail("idempotency_conflict", "La richiesta appartiene a un'altra bozza."); return viewPlan(replay); }
      }
      if (input.id && (!existing || existing.storeId !== storeId)) fail("not_found", "Piano non trovato.");
      if (existing && existing.revision !== input.revision) fail("revision_conflict", "Il piano è stato modificato. Ricarica prima di riprovare.");
      const { requestId: _requestId, ...fields } = structuredClone(input); void _requestId;
      const plan: StoredCustomerPlan = { ...fields, id: existing?.id ?? id(), storeId, name: input.name.trim(), revision: (existing?.revision ?? -1) + 1, published: false,
        ...(existing?.publishedPlan ? { publishedPlan: existing.publishedPlan } : {}),
        ...(existing?.creationRequestId || input.requestId ? { creationRequestId: existing?.creationRequestId ?? input.requestId, creationInputHash: existing?.creationInputHash ?? planInputHash(input), createdBy: existing?.createdBy ?? user?.id } : {}) };
      identity(plan.id); if (!existing && Object.hasOwn(plans, plan.id)) invalid(); plans[plan.id] = plan; return viewPlan(plan);
    }, selection(storeId, "save-plan", user)),
    publish: (user, storeId, planId, revision) => options.repository.transact(state => {
      operator(state, user, storeId); identity(planId); integer(revision, 0, Number.MAX_SAFE_INTEGER);
      const plan = (state as MembershipOrderingState).customerPlans?.[planId];
      if (!plan || plan.storeId !== storeId) return fail("not_found", "Piano non trovato.");
      if (plan.revision !== revision) fail("revision_conflict", "Il piano è stato modificato.");
      const { published: _published, ...input } = viewPlan(plan); void _published; validate(input);
      plan.published = true; plan.revision++; plan.publishedPlan = viewPlan(plan); return viewPlan(plan);
    }, selection(storeId, "publish", user)),
    current: (input, storeId) => { const user = actor(input); return readOrdering(options.repository, state => { store(state, storeId); const current = (state as MembershipOrderingState).customerMemberships?.[customerMembershipKey(user.id, storeId)]; return current ? membershipView(current, now()) : null; }, selection(storeId, "current", user)); },
    purchase: async (input, storeId, planId, requestId) => {
      const user = actor(input); identity(planId); identity(requestId);
      const current = await options.repository.transact(state => {
        store(state, storeId); const typed = state as MembershipOrderingState; const key = customerMembershipKey(user.id, storeId); const records = typed.customerMemberships ??= {};
        const existing = records[key];
        if (existing?.purchaseRequestId === requestId) { if (existing.plan.id !== planId) fail("idempotency_conflict", "La richiesta appartiene a un altro piano."); return structuredClone(existing); }
        if (state.__context?.registrationPending) fail("documents_required", "Completa la registrazione nel tuo profilo.");
        if (state.__context?.benefitsByStore?.[storeId]?.erasurePending) fail("revision_conflict", "Cancellazione in corso per questa sede.");
        if (existing && (["active", "pending", "past_due"].includes(membershipView(existing, now()).status) || existing.refundRequestId && !existing.refundFailed && existing.status !== "refunded")) fail("revision_conflict", "Hai già un piano attivo o un acquisto/rimborso da completare.");
        const plan = typed.customerPlans?.[planId]; if (!plan || plan.storeId !== storeId || !plan.published && !plan.publishedPlan) return fail("not_found", "Piano non disponibile.");
        const stripeAccount = requireRestaurantOrderAccess(state, storeId, "card");
        const next: StoredCustomerMembership = { id: id(), storeId, customerId: user.id, email: user.email, plan: structuredClone(plan.publishedPlan ?? viewPlan(plan)), status: "pending", startsAt: null, endsAt: null, cancelAtPeriodEnd: false, reference: null, purchaseRequestId: requestId, uses: {}, ...(stripeAccount ? { stripeAccount } : {}) };
        if (existing) next.previousContracts = withdrawalContracts(existing).map(item => ({ ...item, previous: true }));
        identity(next.id); records[key] = next; return structuredClone(next);
      }, selection(storeId, "purchase", user));
      try { return await recover(current); } catch (error) { if (error instanceof OrderingError) throw error; return fail("payment_unresolved", "L'esito dell'acquisto è da verificare. Riprova per recuperare lo stesso pagamento."); }
    },
    reconcile: async (input, storeId, membershipId) => { const user = actor(input); identity(membershipId); const saved = await readOrdering(options.repository, state => structuredClone(member(state, user.id, storeId, membershipId)), selection(storeId, "current", user)); return recover(saved); },
    cancelRenewal: async (input, storeId, membershipId, requestId) => {
      const user = actor(input); identity(requestId); identity(membershipId);
      const saved = await options.repository.transact(state => {
        const current = member(state, user.id, storeId, membershipId);
        if (!current.plan.recurring || !current.reference || !["active", "past_due"].includes(current.status)) fail("invalid_transition", "Il rinnovo non è disponibile per questo piano.");
        current.cancelRequestId ??= requestId; return structuredClone(current);
      }, selection(storeId, "cancel", user));
      return (await recover(saved)).membership;
    },
    memberships: (user, storeId) => readOrdering(options.repository, state => { operator(state, user, storeId); return Object.values((state as MembershipOrderingState).customerMemberships ?? {}).filter(item => item.storeId === storeId).map(item => ({ ...membershipView(item, now()), customerId: item.customerId })); }, selection(storeId, "memberships", user)),
    refund: async (user, storeId, membershipId, requestId) => {
      identity(membershipId); identity(requestId);
      const saved = await options.repository.transact(state => {
        operator(state, user, storeId); const current = forAdmin(state, storeId, membershipId);
        if (!current.reference || current.status === "pending") return fail("invalid_transition", "Pagamento del piano non ancora confermato.");
        if (current.refundFailed && current.refundRequestId !== requestId) { current.refundRequestId = requestId; current.refundFailed = false; }
        current.refundRequestId ??= requestId; current.refundReference ??= current.reference; return structuredClone(current);
      }, selection(storeId, "refund", user));
      return (await recover(saved)).membership;
    },
    reconcileJob: async (customerId, storeId, provider) => {
      const current = await readOrdering(options.repository, state => (state as MembershipOrderingState).customerMemberships?.[customerMembershipKey(customerId, storeId)], selection(storeId, "current", null, customerId));
      if (!current || current.status === "refunded" || current.status === "expired" && !(current.refundRequestId && !current.refundFailed)) return { status: "done" };
      if (provider && (provider.account !== current.stripeAccount || provider.membershipId && provider.membershipId !== current.id)) return { status: "done" };
      try {
        const result = await recover(structuredClone(current)); const membership = result.membership;
        if (membership.status === "refunded" || membership.status === "expired" && !membership.refundPending) return { status: "done" };
        return { status: "wait", nextAttemptAt: membership.status === "active" && !membership.refundPending && !(current.cancelRequestId && !membership.cancelAtPeriodEnd) && membership.endsAt && Date.parse(membership.endsAt) > now().getTime() ? membership.endsAt : new Date(now().getTime() + 60_000).toISOString() };
      } catch { return { status: "wait", nextAttemptAt: new Date(now().getTime() + 60_000).toISOString() }; }
    }
  };
  return service;
}
