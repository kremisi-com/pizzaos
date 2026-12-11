import { randomUUID } from "node:crypto";
import { containsGoldenProduct, referencesGoldenProduct } from "../customer-classification";
import { isDeepStrictEqual } from "node:util";
import type { IndividualActor, IndividualLine, IndividualStore, PublicStorePromotion, StorePromotion, StorePromotionContent, StorePromotionMutation, StorePromotionContext, StorePromotionActivation } from "@pizzaos/domain";
import { isCatalogBundle, resolveMealComposition, resolveMenuComposition } from "@pizzaos/domain";
import type { OrderingServiceOptions, OrderingState } from "../ordering-contract";
import type { GroupAccess } from "../group/group-service";
import { OrderingError, publicProduct, validateIndividualLines } from "../ordering-service";
import { inventoryExtraProducts } from "../inventory-extras";
import { readOrdering } from "../ordering-read";
import { mcpStoreWrite } from "../mcp/write-context";
import { orderingCommercialRevision, scopedAvailability, selectionAt } from "../ordering-scope";
import { activeOffer, offerCollection, offerHash, offerPrincipals, publicOffer, validateOfferLines, type OfferOrderingState, type OfferActivationRecord } from "./state";

function invalid(message = "Controlla i dati della promozione."): never { throw new OrderingError("invalid_input", message); }
function object(value: unknown): asserts value is Record<string, unknown> { if (!value || typeof value !== "object" || Array.isArray(value)) invalid(); }
function shape(value: unknown, required: string[], optional: string[] = []): asserts value is Record<string, unknown> {
  object(value); if (required.some(key => !Object.hasOwn(value, key)) || Object.keys(value).some(key => !required.includes(key) && !optional.includes(key))) invalid();
}
function id(value: unknown): asserts value is string { if (typeof value !== "string" || !value || value.length > 200 || ["__proto__", "constructor", "prototype"].includes(value) || value.includes("\0")) invalid(); }
function revision(value: unknown): asserts value is number { if (!Number.isSafeInteger(value) || Number(value) < 0) invalid(); }
const fields = ["title", "caption", "description", "productId", "imageId", "imagePosition", "offer", "startsAt", "endsAt", "inHome"] as const;
export function validateStorePromotionContent(value: unknown, complete = false): asserts value is StorePromotionContent {
  shape(value, [...fields]);
  for (const [field, maximum] of [["title", 100], ["caption", 500], ["description", 10000], ["productId", 200]] as const) if (typeof value[field] !== "string" || value[field].length > maximum || complete && ["title", "productId"].includes(field) && !value[field].trim()) invalid();
  if (value.productId !== "") id(value.productId);
  if (value.imageId !== null) id(value.imageId);
  shape(value.imagePosition, ["x", "y"]); for (const coordinate of Object.values(value.imagePosition)) if (typeof coordinate !== "number" || !Number.isFinite(coordinate) || coordinate < 0 || coordinate > 1) invalid();
  shape(value.offer, ["kind", "value"]);
  if (!["price", "fixed", "percent"].includes(String(value.offer.kind)) || !Number.isSafeInteger(value.offer.value) || Number(value.offer.value) < 0 || Number(value.offer.value) > (value.offer.kind === "percent" ? 10000 : 100000000)) invalid();
  if (complete && value.offer.kind !== "price" && value.offer.value === 0) invalid("Inserisci un beneficio promozionale.");
  if (typeof value.inHome !== "boolean") invalid();
  for (const key of ["startsAt", "endsAt"] as const) if (value[key] !== null && (typeof value[key] !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(value[key]) || !Number.isFinite(Date.parse(value[key])))) invalid();
  if (typeof value.startsAt === "string" && typeof value.endsAt === "string" && Date.parse(value.startsAt) >= Date.parse(value.endsAt)) invalid("La fine deve essere successiva all’inizio.");
}
export function createStorePromotionsService(options: OrderingServiceOptions) {
  const repository = options.repository; const now = options.now ?? (() => new Date()); const makeId = options.id ?? randomUUID;
  const select = (storeId: string, operation: "read" | "write" | "activate", actor?: IndividualActor | null, activationId?: string, groupId?: string) => selectionAt({ kind: "store-offers" as const, operation, storeId, actorId: actor?.id, actorEmail: actor?.email, activationId, groupId }, now);
  function store(state: OrderingState, storeId: string) { id(storeId); const value = state.stores[storeId]; if (!value) throw new OrderingError("not_found", "Sede non trovata."); return value; }
  function authorize(state: OrderingState, actor: IndividualActor | null, storeId: string) {
    store(state, storeId); if (!actor) throw new OrderingError("unauthorized", "Accedi per continuare.");
    if (!options.superadminEmails.some(email => email.toLowerCase() === actor.email.toLowerCase()) && !state.memberships.some(member => member.storeId === storeId && member.email.toLowerCase() === actor.email.toLowerCase())) throw new OrderingError("forbidden", "Non hai accesso a questa sede.");
  }
  function collection(state: OfferOrderingState, storeId: string) { store(state, storeId); const data = offerCollection(state, storeId); return { items: structuredClone(data.items), homeOrder: [...data.homeOrder] }; }
  function find(state: OfferOrderingState, storeId: string, promotionId: string) { id(promotionId); const item = offerCollection(state, storeId).items.find(item => item.id === promotionId); if (!item) throw new OrderingError("not_found", "Promozione non trovata."); return item; }
  function mutable(state: OfferOrderingState, storeId: string) { return (state.storeOffers ??= {})[storeId] ??= offerCollection(state, storeId); }
  function requireRevision(item: StorePromotion, input: { revision: number }) { shape(input, ["revision"]); revision(input.revision); if (item.revision !== input.revision) throw new OrderingError("revision_conflict", "La promozione è cambiata. Conserva le modifiche e rileggi i dati."); }
  function publicStore(state: OfferOrderingState, storeId: string) {
    if (store(state, storeId).siteVisibility?.hidden) throw new OrderingError("not_found", "Sede non disponibile.");
  }
  function getPublic(state: OfferOrderingState, storeId: string, promotionId: string) {
    publicStore(state, storeId);
    const item = find(state, storeId, promotionId);
    if (!activeOffer(item, now())) throw new OrderingError("not_found", "Promozione non disponibile.");
    return publicOffer(item);
  }
  function contextIn(state: OfferOrderingState, storeId: string, promotion: PublicStorePromotion, snapshots?: OfferActivationRecord["products"]): StorePromotionContext {
    const source = store(state, storeId); const current = inventoryExtraProducts(source);
    const target = promotion.productId;
    if (containsGoldenProduct(current, [target, ...(snapshots ?? []).map(product => product.id)])) {
      throw new OrderingError("product_unavailable", "Prodotto non disponibile.");
    }
    const sourceProducts = snapshots ?? current;
    const selected = sourceProducts.find(product => product.id === target); if (!selected) throw new OrderingError("product_unavailable", "Prodotto non disponibile.");
    const permitted = new Set([target, ...(selected.meal?.included ?? []).map(item => item.productId), ...(selected.meal?.steps ?? []).flatMap(step => step.alternatives.map(item => item.productId))]);
    const reserved = scopedAvailability(state, storeId)?.reservedIngredients ?? {};
    const products = sourceProducts.filter(product => permitted.has(product.id)).map(snapshot => {
      const view = publicProduct({ ...structuredClone(snapshot), available: Boolean(current.find(product => product.id === snapshot.id)?.available) }, source, reserved);
      if (view.pairingProductIds) view.pairingProductIds = view.pairingProductIds.filter(id =>
        current.some(product => product.id === id && !referencesGoldenProduct(product, current)));
      return view;
    });
    const catalog: IndividualStore = { id: source.id, name: source.name, latitude: source.latitude, longitude: source.longitude,
      acceptingOrders: source.acceptingOrders, deliveryBands: [], ingredients: [], products, slots: [], ...(source.clientPalette ? { clientPalette: source.clientPalette } : {}),
      ...(source.menu ? { menu: { id: source.menu.id, name: source.menu.name, sections: [{ id: "promotion", name: promotion.title, description: "", productIds: [target] }] } } : {}) };
    return { promotion: structuredClone(promotion), catalog, catalogRevision: orderingCommercialRevision(source) };
  }
  async function checkImage(actor: IndividualActor | null, storeId: string, imageId: string | null) {
    if (!imageId) return; await readOrdering(repository, state => authorize(state, actor, storeId), select(storeId, "read", actor));
    const owns = options.storeImages?.owns ? await options.storeImages.owns(storeId, imageId) : Boolean(await options.storeImages?.get(storeId, imageId));
    if (!owns) invalid("L’immagine non appartiene alla sede.");
  }
  return {
    adminList: (actor: IndividualActor | null, storeId: string) => readOrdering(repository, state => { authorize(state, actor, storeId); return collection(state, storeId); }, select(storeId, "read", actor)),
    create: (actor: IndividualActor | null, storeId: string, input: { requestId: string; duplicateId?: string }) => repository.transact((state: OfferOrderingState) => {
      authorize(state, actor, storeId); shape(input, ["requestId"], ["duplicateId"]); id(input.requestId); if (input.duplicateId !== undefined) id(input.duplicateId);
      mcpStoreWrite(store(state, storeId), storeId, actor?.id);
      const data = mutable(state, storeId); const key = offerHash([actor!.id, input.requestId]); const fingerprint = offerHash(input);
      const receipt = data.requests[key]; if (receipt) { if (receipt.fingerprint !== fingerprint) throw new OrderingError("idempotency_conflict", "Richiesta già usata."); return structuredClone(find(state, storeId, receipt.id)); }
      const draft: StorePromotionContent = input.duplicateId ? structuredClone(find(state, storeId, input.duplicateId).draft) : { title: "", caption: "", description: "", productId: "", imageId: null, imagePosition: { x: 0.5, y: 0.5 }, offer: { kind: "price", value: 0 }, startsAt: null, endsAt: null, inHome: false };
      const item: StorePromotion = { id: makeId(), storeId, revision: 0, draft, published: null, suspended: false, createdAt: now().toISOString() }; id(item.id);
      if (data.items.some(value => value.id === item.id)) invalid(); data.items.push(item); data.homeOrder.push(item.id); data.requests[key] = { fingerprint, id: item.id }; return structuredClone(item);
    }, select(storeId, "write", actor)),
    save: async (actor: IndividualActor | null, storeId: string, promotionId: string, input: StorePromotionMutation) => {
      shape(input, ["changes"]); object(input.changes); if (Object.keys(input.changes).some(key => !fields.includes(key as keyof StorePromotionContent))) invalid();
      if (input.changes.imageId) await checkImage(actor, storeId, input.changes.imageId.value);
      return repository.transact((state: OfferOrderingState) => {
        authorize(state, actor, storeId); const item = find(state, storeId, promotionId); const next = structuredClone(item.draft);
        mcpStoreWrite(store(state, storeId), storeId, actor?.id);
        for (const field of fields) {
          const change = input.changes[field]; if (!change) continue; shape(change, ["expected", "value"]);
          if (!isDeepStrictEqual(item.draft[field], change.expected)) {
            if (isDeepStrictEqual(item.draft[field], change.value)) continue;
            throw new OrderingError("revision_conflict", "Il campo è stato modificato da un altro operatore.");
          }
          Object.assign(next, { [field]: structuredClone(change.value) });
        }
        validateStorePromotionContent(next); if (!isDeepStrictEqual(item.draft, next)) { item.draft = next; item.revision++; } return structuredClone(item);
      }, select(storeId, "write", actor));
    },
    publish: async (actor: IndividualActor | null, storeId: string, promotionId: string, input: { revision: number }) => {
      const image = await readOrdering(repository, (state: OfferOrderingState) => { authorize(state, actor, storeId); return find(state, storeId, promotionId).draft.imageId; }, select(storeId, "read", actor));
      await checkImage(actor, storeId, image);
      return repository.transact((state: OfferOrderingState) => {
        authorize(state, actor, storeId); const item = find(state, storeId, promotionId); requireRevision(item, input); validateStorePromotionContent(item.draft, true);
        mcpStoreWrite(store(state, storeId), storeId, actor?.id);
        const products = inventoryExtraProducts(store(state, storeId));
        const product = products.find(product => product.id === item.draft.productId);
        if (!product?.available || referencesGoldenProduct(product, products)) invalid("Seleziona un prodotto disponibile nel menu pubblico.");
        item.published = structuredClone(item.draft); item.suspended = false; item.revision++; return structuredClone(item);
      }, select(storeId, "write", actor));
    },
    suspend: (actor: IndividualActor | null, storeId: string, promotionId: string, input: { revision: number }) => repository.transact((state: OfferOrderingState) => {
      authorize(state, actor, storeId); const item = find(state, storeId, promotionId); requireRevision(item, input); if (!item.suspended) { item.suspended = true; item.revision++; } return structuredClone(item);
    }, select(storeId, "write", actor)),
    reorder: (actor: IndividualActor | null, storeId: string, input: { expected: string[]; value: string[] }) => repository.transact((state: OfferOrderingState) => {
      authorize(state, actor, storeId); shape(input, ["expected", "value"]); if (!Array.isArray(input.expected) || !Array.isArray(input.value)) invalid(); input.expected.forEach(id); input.value.forEach(id);
      const data = mutable(state, storeId); if (!isDeepStrictEqual(input.expected, data.homeOrder)) { if (isDeepStrictEqual(input.value, data.homeOrder)) return collection(state, storeId); throw new OrderingError("revision_conflict", "L’ordine delle promozioni è cambiato."); }
      if (input.value.length !== data.homeOrder.length || new Set(input.value).size !== input.value.length || input.value.some(value => !data.homeOrder.includes(value))) invalid();
      data.homeOrder = [...input.value]; return collection(state, storeId);
    }, select(storeId, "write", actor)),
    list: (storeId: string) => readOrdering(repository, (state: OfferOrderingState) => { store(state, storeId); const data = offerCollection(state, storeId); return [...data.items].sort((a, b) => data.homeOrder.indexOf(a.id) - data.homeOrder.indexOf(b.id)).filter(item => activeOffer(item, now())).map(publicOffer); }, select(storeId, "read")),
    schedule: (storeId: string) => readOrdering(repository, (state: OfferOrderingState) => {
      publicStore(state, storeId); const data = offerCollection(state, storeId); const at = now();
      const sorted = [...data.items].sort((a, b) => data.homeOrder.indexOf(a.id) - data.homeOrder.indexOf(b.id));
      const instants = sorted.filter(item => item.published && !item.suspended).flatMap(item => [item.published!.startsAt, item.published!.endsAt])
        .filter((value): value is string => value !== null && Date.parse(value) > at.getTime()).sort((a, b) => Date.parse(a) - Date.parse(b));
      return { items: sorted.filter(item => activeOffer(item, at)).map(publicOffer), nextChangeAt: instants[0] ?? null, serverNow: at.toISOString() };
    }, select(storeId, "read")),
    context: (storeId: string, promotionId: string) => readOrdering(repository, (state: OfferOrderingState) => contextIn(state, storeId, getPublic(state, storeId, promotionId)), select(storeId, "read")),
    activationContext: (access: GroupAccess, storeId: string, activationId: string) => readOrdering(repository, (state: OfferOrderingState) => {
      publicStore(state, storeId);
      const grant = state.offerActivations?.[activationId];
      const groups = (state as OfferOrderingState & { groups?: Record<string, { storeId: string; participants: { host: boolean; actorId?: string; capabilityHash?: string }[] }> }).groups;
      const principals = offerPrincipals(access); const group = grant?.groupId ? groups?.[grant.groupId] : undefined;
      const host = group?.storeId === storeId && group.participants.some(person => person.host && (principals.includes(`actor:${person.actorId}`) || principals.includes(`guest:${person.capabilityHash}`)));
      if (!grant || grant.storeId !== storeId || !host && !grant.principals.some(value => principals.includes(value))) throw new OrderingError("not_found", "Attivazione non disponibile.");
      return contextIn(state, storeId, grant.promotion, grant.products);
    }, select(storeId, "read", access.actor, activationId)),
    activate: (access: GroupAccess, storeId: string, promotionId: string, input: { requestId: string; expectedRevision: number; expectedCatalogRevision: string; line: IndividualLine; groupId?: string }): Promise<StorePromotionActivation> => {
      const principals = offerPrincipals(access); if (!principals.length) throw new OrderingError("unauthorized", "Riapri il carrello per continuare.");
      shape(input, ["requestId", "expectedRevision", "expectedCatalogRevision", "line"], ["groupId"]); id(input.requestId); revision(input.expectedRevision); id(input.expectedCatalogRevision); if (input.groupId !== undefined) id(input.groupId);
      const activationId = offerHash([principals[0], storeId, input.requestId]);
      const candidates = principals.map(principal => offerHash([principal, storeId, input.requestId]));
      return repository.transact((state: OfferOrderingState) => {
        publicStore(state, storeId);
        const grants = state.offerActivations ??= {}; const fingerprint = offerHash([promotionId, input]); const previous = candidates.map(id => grants[id]).find(grant => grant && grant.principals.some(principal => principals.includes(principal)));
        if (previous) {
          if (previous.fingerprint !== fingerprint) throw new OrderingError("idempotency_conflict", "La richiesta è già associata a un’altra scelta.");
          if (!previous.orderId && containsGoldenProduct(store(state, storeId).products, previous.products.map(product => product.id))) {
            throw new OrderingError("product_unavailable", "Prodotto non disponibile.");
          }
          return { id: previous.id, promotion: structuredClone(previous.promotion), line: structuredClone(previous.line) };
        }
        const promotion = getPublic(state, storeId, promotionId); const source = store(state, storeId);
        if (promotion.revision !== input.expectedRevision) throw new OrderingError("revision_conflict", "La promozione è cambiata: controlla nuovamente le condizioni.");
        if (orderingCommercialRevision(source) !== input.expectedCatalogRevision) throw new OrderingError("revision_conflict", "Il menu è cambiato: controlla nuovamente le scelte e il prezzo.");
        if (!source.acceptingOrders) throw new OrderingError("slot_unavailable", "La sede non accetta ordini.");
        shape(input.line, ["productId", "quantity", "optionIds", "notes"], ["kind", "selections", "mealSelections"]);
        if (input.line.productId !== promotion.productId || input.line.quantity !== 1 || !Array.isArray(input.line.optionIds) || typeof input.line.notes !== "string") invalid();
        validateIndividualLines([input.line]);
        const products = inventoryExtraProducts(source); const product = products.find(product => product.id === promotion.productId); if (!product?.available) throw new OrderingError("product_unavailable", "Prodotto non disponibile.");
        if (isCatalogBundle(product)) {
          if (!resolveMealComposition(product, input.line.mealSelections ?? [], products).valid) throw new OrderingError("customization_changed", "Controlla le scelte della promozione.");
        } else if (source.menu || product.groups) {
          if (!resolveMenuComposition(product, input.line.selections ?? input.line.optionIds.map(optionId => ({ optionId, quantity: 1 }))).valid) throw new OrderingError("customization_changed", "Controlla le scelte della promozione.");
        } else if (input.line.optionIds.some(id => !product.options.some(option => option.id === id && option.available !== false))) invalid("Personalizzazione non disponibile.");
        let participantId: string | undefined;
        if (input.groupId) {
          const groups = (state as OfferOrderingState & { groups?: Record<string, { storeId: string; status: string; participants: { id: string; host: boolean; actorId?: string; capabilityHash?: string }[] }> }).groups;
          const group = groups?.[input.groupId]; const person = group?.participants.find(person => principals.includes(`actor:${person.actorId}`) || principals.includes(`guest:${person.capabilityHash}`));
          if (!group || group.storeId !== storeId || !person || group.status !== "open" && !(group.status === "closed" && person.host)) throw new OrderingError("forbidden", "Non puoi aggiungere la promozione a questo gruppo."); participantId = person.id;
        }
        const referenced = new Set([product.id, ...(product.meal?.included ?? []).map(item => item.productId), ...(product.meal?.steps ?? []).flatMap(step => step.alternatives.map(item => item.productId))]);
        const line = { ...structuredClone(input.line), promotionActivationId: activationId };
        grants[activationId] = { id: activationId, storeId, principals: [principals[0]], promotion, products: structuredClone(products.filter(item => referenced.has(item.id))), fingerprint, line, ...(input.groupId ? { groupId: input.groupId, participantId } : {}) };
        validateOfferLines(state, storeId, [line], principals, input.groupId); return { id: activationId, promotion: structuredClone(promotion), line };
      }, { ...select(storeId, "activate", access.actor, activationId, input.groupId), offerActivationIds: candidates });
    },
    imageAccess: (actor: IndividualActor | null, storeId: string, imageId?: string) => readOrdering(repository, (state: OfferOrderingState) => {
      if (imageId && !store(state, storeId).siteVisibility?.hidden
        && offerCollection(state, storeId).items.some(item => activeOffer(item, now()) && item.published?.imageId === imageId)) return "published" as const;
      authorize(state, actor, storeId); return "private" as const;
    }, select(storeId, "read", actor)),
    generationContext: (actor: IndividualActor | null, storeId: string, promotionId: string, productId: string) => readOrdering(repository, (state: OfferOrderingState) => {
      authorize(state, actor, storeId); const item = find(state, storeId, promotionId); if (item.draft.productId !== productId) invalid("Salva il prodotto collegato prima di generare.");
      const source = store(state, storeId); const product = inventoryExtraProducts(source).find(product => product.id === productId); if (!product) invalid("Prodotto non presente nel menu pubblicato.");
      return { title: product.name, description: `${product.description}\nPromozione: ${item.draft.title}. ${item.draft.caption}`, ingredients: Object.keys(product.ingredients).map(id => source.ingredients.find(ingredient => ingredient.id === id)?.name).filter((value): value is string => Boolean(value)),
        details: [isCatalogBundle(product) ? "Rappresenta una composizione valida del Menu/Box; le alternative non sono tutte incluse." : "Un solo prodotto protagonista.",
          ...(product.meal?.included ?? []).map(item => { const child = source.products.find(product => product.id === item.productId); return `Sempre incluso: ${child?.name ?? ""}. ${child?.description ?? ""}`; }),
          ...(product.meal?.steps ?? []).map(step => `Scelta «${step.name}»: ${step.alternatives.map(item => source.products.find(product => product.id === item.productId)?.name).filter(Boolean).join(", ")}. Sono alternative, non tutte incluse.`),
          "Fotografia ritagliabile per banner: cibo sulla destra, spazio pulito sulla sinistra, senza scritte."], palette: { primary: source.clientPalette?.primary ?? "#B74424", secondary: source.clientPalette?.secondary ?? "#0A384F" } };
    }, select(storeId, "read", actor))
  };
}
export type StorePromotionsService = ReturnType<typeof createStorePromotionsService>;
