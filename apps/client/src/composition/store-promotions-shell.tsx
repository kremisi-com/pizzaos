"use client";

import { PizzaLoading } from "@/features/loading";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { orderingSubdomainForHost, storePromotionLinkPath, type GroupSnapshot, type IndividualStore, type StorePromotionActivation, type UpdateScope } from "@pizzaos/domain";
import { StorePromotionsScreen } from "../features/store-promotions";
import { readCheckoutAttempt, readIndividualDraft, readOrderModification, writeIndividualDraft } from "../features/individual-ordering";
import { appendMenuLine } from "../features/menu";
import { useStoreClientTheme } from "../features/identity";
import { createIndividualApi, IndividualApiError } from "./api/individual-api";
import { createGroupOrderingApi } from "./api/group-ordering-api";
import { createStorePromotionsApi } from "./api/store-promotions-api";
import { usePilotUpdates } from "./use-pilot-updates";

export function StorePromotionsShell({ promotionId, orderingDomain }: { promotionId?: string; orderingDomain?: string }) {
  const individual = useMemo(() => createIndividualApi(), []);
  const groups = useMemo(() => createGroupOrderingApi(), []);
  const api = useMemo(() => createStorePromotionsApi(), []);
  const [store, setStore] = useState<IndividualStore | null>(null);
  const [group, setGroup] = useState<GroupSnapshot | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const adding = useRef(false);
  useStoreClientTheme(store);
  const invalidate = useCallback(() => setRetry(value => value + 1), []);
  const scopes: UpdateScope[] = store ? [{ kind: "public-store", id: store.id }, { kind: "customer", id: "self" }] : [];
  if (group && group.role !== "visitor") scopes.push({ kind: "group", id: group.id });
  usePilotUpdates(scopes, invalidate);
  useEffect(() => {
    window.addEventListener("focus", invalidate); window.addEventListener("online", invalidate);
    return () => { window.removeEventListener("focus", invalidate); window.removeEventListener("online", invalidate); };
  }, [invalidate]);
  useEffect(() => {
    let active = true;
    setError("");
    void (async () => {
      const stores = await individual.stores();
      const query = new URLSearchParams(location.search);
      const linked = Boolean(promotionId && query.get("campagna") === "1");
      const desired = query.get("sede") ?? readIndividualDraft(localStorage)?.storeId;
      const selected = stores.find(item => item.id === desired) ?? (linked ? undefined : stores[0]);
      if (!selected) throw new Error("Sede non disponibile.");
      if (linked && promotionId && api.destination) {
        const subdomain = selected.orderingSubdomain;
        const host = `${subdomain}.${orderingDomain}`;
        if (orderingDomain && subdomain && host !== location.hostname && orderingSubdomainForHost(host, orderingDomain) === subdomain) {
          if (active) location.replace(`https://${host}${storePromotionLinkPath(selected.id, promotionId)}`);
          return;
        }
        try {
          const destination = await api.destination(selected.id, promotionId);
          if (destination.kind === "category") {
            if (active) location.replace(`/ordina?categoria=${encodeURIComponent(destination.categoryId)}`);
            return;
          }
        } catch (failure) {
          if (!(failure instanceof IndividualApiError && failure.code === "not_found")) throw failure;
          if (active) location.replace("/ordina");
          return;
        }
      }
      const [catalog, context] = await Promise.all([individual.catalog(selected.id), groups.context(selected.id)]);
      if (context.conflicts?.length) throw new Error("Risolvi il carrello condiviso corrente prima di attivare una promozione.");
      const current = context.groups.find(item => item.id === context.activeId) ?? null;
      if (active) { setStore(catalog); setGroup(current); }
    })().catch(failure => { if (active) setError(failure instanceof Error ? failure.message : "Non è stato possibile caricare la sede."); });
    return () => { active = false; };
  }, [api, individual, groups, orderingDomain, promotionId, retry]);

  async function add(activation: StorePromotionActivation) {
    if (!store || adding.current) throw new Error("Un’aggiunta è già in corso.");
    adding.current = true;
    try {
      if (readOrderModification(localStorage) || readCheckoutAttempt(localStorage)) throw new Error("Completa o recupera l’operazione corrente prima di aggiungere una promozione.");
      const context = await groups.context(store.id);
      const current = context.groups.find(item => item.id === context.activeId) ?? null;
      if (context.conflicts?.length || current?.id !== group?.id) throw new Error("Il carrello è cambiato. Riapri il carrello prima di completare l’aggiunta.");
      if (current) {
        const latest = await groups.read(current.id);
        const own = latest.participants.find(person => person.id === latest.participantId);
        if (!own || latest.status !== "open" || latest.checkoutPending || latest.exitStatus
          || own.payment && ["processing", "requires_action", "paid", "refund_pending", "refund_failed"].includes(own.payment.status)) throw new Error("Le tue scelte sono bloccate. Riapri il carrello condiviso.");
        if (own.lines.some(line => line.promotionActivationId === activation.id)) return;
        try {
          const saved = await groups.replaceLines(latest.id, { participantId: own.id, revision: latest.revision, lines: appendMenuLine(own.lines, activation.line) });
          setGroup(saved);
        } catch (failure) {
          // A lost response may follow a commit. Never repeat the write against a replacement revision.
          const recovered = await groups.read(latest.id).catch(() => null);
          if (recovered?.participants.find(person => person.id === own.id)?.lines.some(line => line.promotionActivationId === activation.id)) { setGroup(recovered); return; }
          throw failure;
        }
      } else {
        const draft = readIndividualDraft(localStorage);
        if (draft && draft.storeId !== store.id && draft.lines.length) throw new Error("Hai prodotti di un’altra sede nel carrello. Gestiscili prima di aggiungere la promozione.");
        const cart = draft?.storeId === store.id ? draft : { storeId: store.id, lines: [], mode: "pickup" as const, slotId: null, notes: "" };
        const lines = appendMenuLine(cart.lines, activation.line);
        const token = individual.cartPrices && !cart.lines.length ? crypto.randomUUID() : cart.priceToken;
        writeIndividualDraft(localStorage, { ...cart, lines, priceToken: token });
        if (token && !cart.lines.length && individual.cartPrices) {
          // The activation and choices are already saved. Reopening the cart can retry the price read.
          await individual.cartPrices(store.id, { token, action: "start", lines }).catch(() => undefined);
        }
      }
    } finally { adding.current = false; }
  }
  if (error) return <main><p role="alert">{error}</p><button type="button" onClick={() => setRetry(value => value + 1)}>Riprova</button><p><a href="/ordina/carrello">Apri il carrello</a></p></main>;
  if (!store) return <PizzaLoading label="Caricamento della sede…" />;
  const own = group?.participants.find(person => person.id === group.participantId);
  const locked = Boolean(group && (!own || group.status !== "open" || group.checkoutPending || group.exitStatus
    || own.payment && ["processing", "requires_action", "paid", "refund_pending", "refund_failed"].includes(own.payment.status)));
  return <StorePromotionsScreen key={`${store.id}-${promotionId ?? "list"}`} api={api} storeId={store.id} promotionId={promotionId}
    groupId={group?.id} onAdd={add} disabled={locked} refreshVersion={retry} />;
}
