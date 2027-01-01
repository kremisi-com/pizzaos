import {
  addQuantity, currentDeliveryCoordinates, fulfillmentWindow, isCatalogBundle, isQuantity, resolveMealComposition,
  resolveMenuComposition, type IndividualAdditionQuote, type IndividualCart, type IndividualLine, type IndividualOrder,
  type IndividualQuote, type IndividualSlot, type IndividualStore
} from "@pizzaos/domain";
import { cartAvailabilityIssues, type PricedAvailabilityLine } from "./cart-availability";
import { lockedLinePrice, priceWindowKey, type PriceWindow } from "./cart-prices";
import { observeDemand, requestedLoad } from "./checkout-demand";
import { containsGoldenProduct, individualClassification, restrictedLine } from "./customer-classification";
import { planner, windows } from "./delivery-planning";
import { inventoryExtraProducts } from "./inventory-extras";
import type { OperationalRoadTime } from "./operational-planning";
import { operatorCapacity } from "./operator-capacity";
import { upcomingOrderSlots } from "./order-calendar";
import { type createOrderingCatalog, currentPriceCatalog, describeFood, standaloneProductIds } from "./ordering-catalog";
import type { GroupCanonicalContext, OrderingServiceOptions } from "./ordering-contract";
import { OrderingError } from "./ordering-error";
import { cleanCart, fail, invalid, record, validCart } from "./ordering-input";
import { scopedAvailability } from "./ordering-scope";
import { orderingSelectionError } from "./ordering-selection";
import { copy, getStore, hash, ingredientsReserved, type State } from "./ordering-state";
import { manualFit, ovenUnits, snapshotOven } from "./oven-capacity";
import { withProductDoses } from "./product-dose";
import { requireRestaurantOrderAccess } from "./restaurant-order-access";
import { trackedRecipe } from "./stock-availability";
import { activatedProducts, activationIn, promotionBasePrice } from "./store-promotions/state";

export function distanceKm(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }): number {
  const radians = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * radians; const dLon = (b.longitude - a.longitude) * radians;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * radians) * Math.cos(b.latitude * radians) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
}

export const priceReview = () => fail("price_changed", "I prezzi o le scelte sono cambiati. Ricontrolla il carrello prima di continuare.");

export function createOrderingQuotes(
  options: Pick<OrderingServiceOptions, "requireCoordinateTime" | "requireServiceCalendar" | "demand">,
  now: () => Date,
  { ensureCalendar, remainingSlots }: Pick<ReturnType<typeof createOrderingCatalog>, "ensureCalendar" | "remainingSlots">
) {

  function checkCoordinateAge(cart: IndividualCart) {
    if (cart.mode === "delivery" && cart.address && (options.requireCoordinateTime || cart.address.coordinatesAt !== undefined)
        && !currentDeliveryCoordinates(cart.address.coordinatesAt, now().getTime())) fail("invalid_input", "Indirizzo non valido.");
  }

  function priceLinesIn(state: State, storeId: string, cartLines: IndividualLine[], context?: GroupCanonicalContext, guarantee?: PriceWindow, goldenAllowed = false) {
    const store = getStore(state, storeId);
    requireRestaurantOrderAccess(state, storeId);
    if (!store.acceptingOrders) fail("slot_unavailable", "La sede non accetta ordini in questo momento.");
    const recipe: Record<string, number> = {};
    let subtotalCents = 0;
    const products = inventoryExtraProducts(store);
    const window = context?.priceWindow ?? guarantee;
    const currentPrices = window ? currentPriceCatalog(store, goldenAllowed) : undefined;
    const standalone = standaloneProductIds(store);
    const availabilityLines: PricedAvailabilityLine[] = [];
    const lines = cartLines.map((line, index) => {
      const availabilityLine: PricedAvailabilityLine = { name: products.find(item => item.id === line.productId)?.name ?? "Prodotto non più presente nel menu", recipe: {} };
      availabilityLines.push(availabilityLine);
      const locked = context?.lockedLines.find(item => item.index === index);
      if (locked) {
        availabilityLine.name = locked.line.name;
        availabilityLine.recipe = { ...locked.recipe };
        availabilityLine.aggregate = true;
        for (const [key, quantity] of Object.entries(locked.recipe)) recipe[key] = addQuantity(recipe[key] ?? 0, quantity);
        subtotalCents += locked.line.unitCents * locked.line.quantity;
        return { ...copy(locked.line), notes: line.notes };
      }
      if (!goldenAllowed && restrictedLine(store, line)) {
        fail("product_unavailable", "Un prodotto del carrello non è disponibile. Controlla le tue scelte.");
      }
      const grant = activationIn(state, storeId, line);
      if (grant?.orderId) fail("invalid_transition", "La promozione è già stata usata in un ordine.");
      if (grant && containsGoldenProduct(store.products, grant.products.map(product => product.id))) {
        fail("product_unavailable", "Un prodotto del carrello non è disponibile. Controlla le tue scelte.");
      }
      const configuredProducts = grant ? withProductDoses(store, activatedProducts(state, storeId, line, products)) : products;
      const product = configuredProducts.find(item => item.id === line.productId);
      if (!product?.available || !grant && standalone && !standalone.has(product.id)) {
        availabilityLine.unavailable = true;
        return { productId: line.productId, name: availabilityLine.name, quantity: line.quantity, unitCents: 0, optionIds: [...line.optionIds], notes: line.notes };
      }
      const expectedKind = product.pizza ? product.pizza.kind === "taste" ? "pizza_taste" : "pizza_formula" : "product";
      if (line.kind !== undefined && line.kind !== expectedKind) fail("customization_changed", "Il tipo di pizza è cambiato: scegli nuovamente la composizione.");
      const addRecipe = (requirements: Record<string, number | null>) => {
        availabilityLine.recipe = requirements;
        for (const [ingredientId, units] of Object.entries(requirements)) {
          if (units === null) continue;
          const next = addQuantity(recipe[ingredientId] ?? 0, units, line.quantity);
          if (!isQuantity(next)) fail("invalid_input", "Quantità troppo grande.");
          recipe[ingredientId] = next;
        }
      };
      const optionIds = [...line.optionIds].sort();
      const result = { productId: product.id, name: product.name, quantity: line.quantity, unitCents: product.priceCents, optionIds, notes: line.notes };
      const guaranteed = window && currentPrices && !grant
        ? lockedLinePrice(window, currentPrices, { line, lineIndex: index, participantId: context?.priceParticipants?.[index] })
        : undefined;
      if (window && !grant && (!guaranteed || window.firstOffer || now().getTime() >= window.expiresAt)) priceReview();
      const promoted = (unitCents: number) => {
        if (!grant) return { unitCents: guaranteed?.unitCents ?? unitCents };
        const discountCents = Math.min(unitCents, product.priceCents - promotionBasePrice(product.priceCents, grant.promotion.offer));
        return { unitCents: unitCents - discountCents, promotion: { activationId: grant.id, title: grant.promotion.title, originalUnitCents: unitCents, discountCents } };
      };
      if (isCatalogBundle(product)) {
        if (line.optionIds.length || line.selections?.length) invalid("Menu e Box ammettono solo le scelte dei propri prodotti del catalogo.");
        const childIds = [...(product.meal?.included ?? []).map(item => item.productId), ...(line.mealSelections ?? []).map(item => item.productId)];
        if (childIds.some(id => !products.find(item => item.id === id)?.available)) {
          availabilityLine.unavailable = true;
          return result;
        }
        const resolved = resolveMealComposition(describeFood(product, store), line.mealSelections ?? [], configuredProducts.map(item => describeFood(item, store)));
        if (!resolved.valid) fail("customization_changed", "Controlla prodotti, quantità e personalizzazioni di Menu e Box.");
        addRecipe(resolved.recipe);
        subtotalCents += promoted(resolved.unitCents).unitCents * line.quantity;
        if (!Number.isSafeInteger(subtotalCents)) invalid("Totale non valido.");
        return { ...result, ...promoted(resolved.unitCents), composition: guaranteed?.composition ?? resolved.composition };
      }
      if (line.mealSelections !== undefined) invalid("Le scelte di catalogo sono disponibili soltanto per Menu e Box.");
      if (store.menu || product.groups) {
        const selections = line.selections ?? optionIds.map(optionId => ({ optionId, quantity: 1 }));
        const ordered = [...selections].sort((left, right) => left.optionId.localeCompare(right.optionId));
        const resolved = resolveMenuComposition(describeFood(product, store), ordered);
        if (!resolved.valid) fail("customization_changed", "Controlla le scelte di un prodotto nel carrello.");
        addRecipe(resolved.recipe);
        subtotalCents += promoted(resolved.unitCents).unitCents * line.quantity;
        if (!Number.isSafeInteger(subtotalCents)) invalid("Totale non valido.");
        return { ...result, ...promoted(resolved.unitCents), composition: guaranteed?.composition ?? resolved.composition };
      }
      if (line.selections?.length) fail("customization_changed", "Personalizzazione non più disponibile.");
      const requirements = { ...product.ingredients };
      for (const optionId of line.optionIds) {
        const option = product.options.find(item => item.id === optionId);
        if (!option || option.available === false) fail("invalid_input", "Personalizzazione non più disponibile.");
        result.unitCents += option.priceCents;
        for (const [id, units] of Object.entries(option.ingredients)) {
          const previous = requirements[id];
          requirements[id] = units === null || previous === null ? null : addQuantity(previous ?? 0, units);
        }
      }
      addRecipe(requirements);
      subtotalCents += promoted(result.unitCents).unitCents * line.quantity;
      if (!Number.isSafeInteger(subtotalCents) || !Number.isSafeInteger(result.unitCents)) invalid("Totale non valido.");
      return { ...result, ...promoted(result.unitCents), ...(guaranteed?.composition ? { composition: guaranteed.composition } : {}) };
    });
    const reserved = ingredientsReserved(state, store.id, context?.reservationIds);
    const scoped = scopedAvailability(state, store.id);
    for (const item of availabilityLines) for (const ingredientId of Object.keys(item.recipe)) {
      if (scoped && !scoped.ingredientIds.has(ingredientId)) throw orderingSelectionError();
    }
    const issues = cartAvailabilityIssues(store, cartLines, availabilityLines, reserved);
    if (issues.length) {
      const error = new OrderingError(issues.some(issue => issue.reason === "unavailable") ? "product_unavailable" : "inventory_changed",
        "Alcuni prodotti superano la disponibilità. Correggi le quantità indicate.");
      error.availability = { storeId: store.id, lines: copy(cartLines), issues };
      throw error;
    }
    return { lines:store.orderSchedule?.services?snapshotOven(store,lines):lines, subtotalCents, recipe: trackedRecipe(recipe, store) };
  }

  function adjacentSlots(slots: IndividualSlot[], cart: IndividualCart, store: IndividualStore) {
    const first = slots.find(item => item.id === cart.slotId);
    const second = slots.find(item => item.id === cart.flexibleSlotId);
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: store.timeZone ?? "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit" });
    if (!first?.endsAt || !second?.endsAt || first.id === second.id
      || !Number.isFinite(Date.parse(first.endsAt)) || !Number.isFinite(Date.parse(second.endsAt))
      || Date.parse(first.startsAt) >= Date.parse(first.endsAt) || Date.parse(second.startsAt) >= Date.parse(second.endsAt)
      || Date.parse(first.endsAt) !== Date.parse(second.startsAt)
      || day.format(new Date(first.startsAt)) !== day.format(new Date(second.startsAt))) {
      fail("slot_unavailable", "Le fasce flessibili non sono più disponibili: scegli un nuovo orario.");
    }
    return [first, second];
  }

  function chooseSlot(
    state: State, store: State["stores"][string], cart: IndividualCart, lines: IndividualQuote["lines"],
    reservedSlot: Omit<IndividualSlot, "capacity"> | undefined, advise: boolean,
    roads: OperationalRoadTime | undefined, operatorPreview: boolean
  ) {
    const instant = now().getTime();
    ensureCalendar(state, store, instant);
    const slots = reservedSlot ? [] : remainingSlots(state, store, instant).filter(slot=>!slot.service || slot.service===cart.mode);
    const load=ovenUnits(store,lines);
    let candidates = slots;
    let operatorWindows = slots;
    let operatorFit: ReturnType<typeof planner> | undefined;
    let advice: IndividualQuote["planningAdvice"];
    if (!reservedSlot && store.operationalSettings?.planning?.enabled) {
      const options = windows(store, upcomingOrderSlots(state,store,instant),instant);
      const flexible = cart.flexibleSlotId !== undefined;
      if (flexible && cart.flexibleSlotId !== cart.slotId) fail("slot_unavailable","Verifica la fascia flessibile.");
      const fit = planner(state,store,instant,undefined,roads);
      const offered = flexible ? options.flexible : options.normal;
      operatorWindows = offered;
      operatorFit = fit;
      if (advise) {
        const available: string[] = [];
        const best = new Map<string,{cost:number;id:string}>();
        for (const choice of [...options.normal,...options.flexible]) {
          const cost = fit(choice,cart,lines);
          if (cost === undefined) continue;
          available.push(choice.id);
          const key = choice.id.slice(0,6)+new Date(choice.startsAt).toLocaleDateString("sv-SE",{timeZone:store.timeZone??"Europe/Rome"});
          if (cost < (best.get(key)?.cost ?? Infinity)) best.set(key,{cost,id:choice.id});
        }
        advice = {available, suggested:cart.slotId && available.includes(cart.slotId)?[]:cart.mode==="delivery"?[...best.values()].map(item=>item.id):[]};
        const allowed = new Set(available);
        candidates = offered.filter(item=>allowed.has(item.id));
      } else {
        const selected = offered.find(item=>(cart.slotId===null || item.id===cart.slotId) && fit(item,cart,lines)!==undefined);
        candidates = selected?[selected]:[];
      }
      if (flexible) candidates = candidates.filter(item=>item.id===cart.slotId);
    } else if(!reservedSlot && store.orderSchedule?.services){
      if(cart.flexibleSlotId!==undefined)fail("slot_unavailable","Verifica la fascia selezionata.");
      const fits=manualFit(state,store,instant);
      candidates=slots.filter(slot=>fits(slot,cart.mode,load));
      if(advise)advice={available:candidates.map(s=>s.id),suggested:[]};
    } else if (!reservedSlot && cart.flexibleSlotId !== undefined) {
      candidates = adjacentSlots(slots, cart, store);
    }
    const regular = reservedSlot ?? candidates.find(item => item.capacity > 0 && (cart.flexibleSlotId !== undefined || cart.slotId === null || item.id === cart.slotId));
    const override = operatorPreview && !regular && cart.slotId && cart.flexibleSlotId === undefined
      ? operatorCapacity(state, store, instant, cart, lines, load,
        operatorFit || store.orderSchedule?.services ? operatorWindows : upcomingOrderSlots(state, store, instant),
        candidates, operatorFit) : undefined;
    const slot = regular ?? override?.slot;
    if(!operatorPreview && !reservedSlot && options.demand && store.orderSchedule?.services){
      const requested=cart.slotId?slots.find(s=>s.id===cart.slotId)??(cart.flexibleSlotId?
        windows(store,upcomingOrderSlots(state,store,instant),instant).flexible.find(s=>s.id===cart.slotId):undefined):undefined;
      observeDemand(options.demand.save,cart,store.timeZone,instant,requested,slot,
        !slot && !!advice?.available.length,!!store.operationalSettings?.planning?.enabled,
        () => requestedLoad(store,lines,load));
    }
    if(!slot){
      const error=new OrderingError("slot_unavailable","La fascia non è più disponibile: scegli un nuovo orario.");
      if(advice){
        const valid=new Set(advice.available);
        const first=slots.find(s=>s.id===cart.slotId);
        const nearest=slots.filter(s=>valid.has(s.id)).sort((a,b)=>first?
          Math.abs(Date.parse(a.startsAt)-Date.parse(first.startsAt))-Math.abs(Date.parse(b.startsAt)-Date.parse(first.startsAt)):0)[0];
        error.planningAdvice={...advice,suggested:nearest?[nearest.id]:advice.suggested};
      }
      throw error;
    }
    return { load, slot, advice, override };
  }

  function deliveryFee(store: IndividualStore, cart: IndividualCart, subtotalCents: number) {
    if (cart.mode !== "delivery" || !cart.address) return 0;
    const distance = distanceKm(store, cart.address);
    const band = store.deliveryBands.find(item => distance <= item.upToKm);
    if (!band) fail("outside_delivery_area", "Indirizzo fuori copertura: puoi scegliere il ritiro.");
    if (subtotalCents < band.minimumCents) fail("minimum_not_met", "Il carrello non raggiunge il minimo per la consegna.");
    return band.feeCents;
  }

  function quoteIn(state: State, cart: IndividualCart, reservedSlot?: Omit<IndividualSlot, "capacity">, context?: GroupCanonicalContext, actorId?: string, advise = false, roads?:OperationalRoadTime, operatorPreview = false, frozen?: {quote: IndividualQuote; recipe: Record<string, number>}): { quote: IndividualQuote; recipe: Record<string, number> } {
    validCart(cart);
    if (!reservedSlot) checkCoordinateAge(cart);
    const store = getStore(state, cart.storeId);
    if(!reservedSlot && options.requireServiceCalendar && !store.orderSchedule?.services)fail("slot_unavailable","La sede deve configurare gli orari di servizio.");
    const individualWindow = cart.priceToken ? state.cartPriceWindows?.[priceWindowKey(cart.storeId, cart.priceToken)] : undefined;
    if (cart.priceToken && !individualWindow) priceReview();
    const rules = individualClassification(state, store.id, actorId);
    const { lines, subtotalCents, recipe } = frozen ? { ...frozen.quote, recipe: frozen.recipe } : priceLinesIn(state, cart.storeId, cart.lines, context, individualWindow, !context && rules.goldenlist);
    const { load, slot, advice, override } = chooseSlot(state, store, cart, lines, reservedSlot, advise, roads, operatorPreview);
    const deliveryCents = deliveryFee(store, cart, subtotalCents);
    const totalCents = subtotalCents + deliveryCents;
    if (!Number.isSafeInteger(totalCents)) fail("invalid_input", "Totale non valido.");
    const recipeRevision = hash(JSON.parse(JSON.stringify([store.menu?.id, store.products]), (_key, value: unknown) =>
      record(value) ? Object.fromEntries(Object.entries(value).sort(([a],[b]) => a.localeCompare(b))) : value));
    const details = { ...(override ? { operatorWarning: override.warning } : {}), ...(store.orderSchedule?.services?{ovenUnits:load}:{}), subtotalCents, deliveryCents, totalCents, slotId: slot.id, slotStartsAt: slot.startsAt,
      ...(slot.endsAt ? { slotEndsAt: slot.endsAt, ...(slot.timeZone !== undefined ? { slotTimeZone: slot.timeZone } : {}) } : {}), lines };
    const guarantee = individualWindow ?? context?.priceWindow;
    return { quote: { ...details, recipeRevision, ...(advice ? { planningAdvice: advice } : {}), ...(rules.blacklist || store.cashAllowed === false ? { cashAllowed: false } : {}), fingerprint: hash({ cart: cleanCart(cart), details, recipe, ...(store.menu && !guarantee ? { menu: store.menu.id } : {}),
      ...(override ? { impact: override.impact } : {}), ...(guarantee ? { priceWindow: [guarantee.expiresAt, guarantee.extended, guarantee.reviewed] } : {}) }) }, recipe: trackedRecipe(recipe, store) };
  }

  function additionQuoteIn(state: State, order: IndividualOrder, lines: IndividualLine[]): { result: IndividualAdditionQuote; recipe: Record<string, number> } {
    if(options.requireServiceCalendar&&!getStore(state,order.storeId).orderSchedule?.services)
      fail("slot_unavailable","La sede deve configurare gli orari di servizio.");
    if (order.method === "cash" && individualClassification(state, order.storeId, order.customerId).blacklist) {
      fail("online_payment_required", "Per questo ordine non è più possibile aggiungere prodotti.");
    }
    const window = fulfillmentWindow(order);
    const deltaCart: IndividualCart = { storeId: order.storeId, lines, mode: "pickup", slotId: window.slotId, notes: "" };
    const { quote: delta, recipe } = quoteIn(state, deltaCart, {
      id: window.slotId, startsAt: window.slotStartsAt, endsAt: window.slotEndsAt, timeZone: window.slotTimeZone
    }, undefined, order.settlement ? undefined : order.customerId);
    const subtotalCents = order.quote.subtotalCents + delta.subtotalCents;
    const totalCents = order.quote.totalCents + delta.subtotalCents;
    if (!Number.isSafeInteger(totalCents) || !Number.isSafeInteger(subtotalCents)) fail("invalid_input", "Totale non valido.");
    const fingerprint = hash({ orderId: order.id, original: order.quote, delta });
    const quote: IndividualQuote = { ...copy(order.quote), fingerprint, subtotalCents, totalCents, lines: [...copy(order.quote.lines), ...delta.lines] };
    const store = getStore(state,order.storeId);
    if(store.orderSchedule?.services){
      quote.ovenUnits=(order.quote.ovenUnits??ovenUnits(store,order.quote.lines))+(delta.ovenUnits??0);
      if(!store.operationalSettings?.planning?.enabled && !manualFit(state,store,now().getTime(),order.id)(
        {id:window.slotId,startsAt:window.slotStartsAt,endsAt:window.slotEndsAt,capacity:1},order.cart.mode,quote.ovenUnits))
        fail("slot_unavailable","La fascia non può accogliere altri prodotti.");
    }
    if (store.operationalSettings?.planning?.enabled && planner(state,store,now().getTime(),order.id)(
      {id:window.slotId,startsAt:window.slotStartsAt,endsAt:window.slotEndsAt,capacity:1},order.cart,quote.lines)===undefined) {
      fail("slot_unavailable","La fascia non può accogliere altri prodotti.");
    }
    if (quote.promotions) {
      quote.promotions.originalSubtotalCents += delta.subtotalCents;
      quote.promotions.netSubtotalCents = subtotalCents;
      quote.promotions.lines.push(...delta.lines.map(line => ({ productId: line.productId, grossCents: line.quantity * line.unitCents, discountCents: 0, netCents: line.quantity * line.unitCents })));
    }
    return { result: { fingerprint, deltaCents: delta.subtotalCents, quote }, recipe };
  }

  return { checkCoordinateAge, priceLinesIn, quoteIn, additionQuoteIn };
}
