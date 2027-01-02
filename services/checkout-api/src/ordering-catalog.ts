import {
  addQuantity, fulfillmentWindow, isCatalogBundle, mealIncludedDoughOptionId, type IndividualActor,
  type IndividualProduct, type IndividualSlot, type IndividualStore
} from "@pizzaos/domain";
import { applyPriceCatalog, type PriceCatalog, type PriceWindow } from "./cart-prices";
import { catalogBundleAvailable } from "./catalog-bundle-availability";
import { individualClassification, referencesGoldenProduct } from "./customer-classification";
import { windows } from "./delivery-planning";
import { preparationIngredientIds } from "./ingredient-preparation";
import { inventoryExtraProducts } from "./inventory-extras";
import { activateOrderCalendar, protectedOrderDates, upcomingOrderSlots } from "./order-calendar";
import type { OrderingServiceOptions, OrderingState } from "./ordering-contract";
import { fail } from "./ordering-input";
import { scopedAvailability } from "./ordering-scope";
import { orderingSelectionError } from "./ordering-selection";
import { copy, getStore, ingredientsReserved, occupiedOrders, type State } from "./ordering-state";
import { inventoryWithDoses } from "./product-dose";
import { bypassStock, hasZeroStock } from "./stock-availability";
import { storeConfigurationVersion } from "./store-configuration-version";

export function describeFood(product: IndividualProduct, store: IndividualStore): IndividualProduct {
  const used = new Set([...Object.keys(product.ingredients), ...product.options.flatMap(option => Object.keys(option.ingredients))]);
  const preparation = Object.fromEntries([...preparationIngredientIds(product)].flatMap(id => {
    const mode = product.ingredientPreparation?.[id] ?? store.ingredients.find(item => item.id === id)?.preparation;
    return mode ? [[id, mode]] : [];
  }));
  return { ...product, ...(Object.keys(preparation).length ? { ingredientPreparation: preparation } : {}), foodIngredients: store.ingredients.filter(item => used.has(item.id))
    .map(({ id, name, food }) => ({ id, name, ...(food ? { food } : {}) })) };
}

/** Only the published category membership determines standalone sale; legacy stores have no restriction. */
export function standaloneProductIds(store: IndividualStore): Set<string> | undefined {
  return store.menu ? new Set(store.menu.sections.filter(section => section.hidden !== true).flatMap(section => section.productIds)) : undefined;
}

export function publicProduct(product: IndividualProduct, store: IndividualStore, reserved: Record<string, number>): IndividualProduct {
  const remaining = new Map(store.ingredients.map(item => [item.id, bypassStock(item, store) ? Infinity : addQuantity(item.stock ?? 0, -(reserved[item.id] ?? 0))]));
  const removable = new Set(product.options.flatMap(option => option.removesIngredientIds ?? []));
  const specificRemovable = new Set(product.options.filter(option => !option.pizza).flatMap(option => option.removesIngredientIds ?? []));
  const ingredientPossible = (id: string, units: number | null) => remaining.has(id)
    && (units === null ? store.ingredients.some(item => item.id === id && (item.stock !== 0 || store.outOfStockBehavior === "allow")) : (remaining.get(id) ?? 0) >= units);
  const possible = (recipe: Record<string, number | null>, allowRemovals = false) => Object.entries(recipe).every(([id, units]) => ((allowRemovals && removable.has(id)) || ingredientPossible(id, units)));
  const base = Object.entries(product.ingredients).filter(([id]) => !removable.has(id));
  const managed = Boolean(store.menu || product.groups);
  const maxAvailable = managed && base.length ? Math.max(0, Math.min(...base.map(([id, units]) => units === null ? Infinity : Math.floor(Math.round((remaining.get(id) ?? 0) * 1000) / Math.round(units * 1000))))) : undefined;
  function optionPossible(option: IndividualProduct["options"][number]) {
    const component = option.pizza && ["dough", "base", "format"].includes(option.pizza.kind);
    if (product.pizza?.inventoryMode === "dough-format" && option.pizza?.kind === "dough") {
      return Object.keys(option.ingredients).every(id => product.options.some(candidate => {
        const format = candidate.pizza;
        if (format?.kind !== "format" || candidate.available === false) return false;
        const dose = format.doughQuantities && Object.hasOwn(format.doughQuantities, id) ? format.doughQuantities[id] : format.doughQuantity;
        return ingredientPossible(id, dose ?? null);
      }));
    }
    return Object.entries(option.ingredients).every(([id, units]) =>
      (component && specificRemovable.has(id) || ingredientPossible(id, units)));
  }
  const breadUnavailable = Boolean(product.sandwich && !product.options.some(option => option.sandwich && option.available !== false && optionPossible(option)));
  const zeroBlocked = store.outOfStockBehavior !== "allow" && hasZeroStock(product.ingredients, store);
  const soldOut = product.available && (breadUnavailable || zeroBlocked || base.some(([id, units]) => units !== null && (remaining.get(id) ?? 0) < units));
  const hiddenOptions = new Set(store.outOfStockBehavior === "hide"
    ? product.options.filter(option => hasZeroStock(option.ingredients, store)).map(option => option.id) : []);
  const includedDough = product.options.find(option => option.id === mealIncludedDoughOptionId(product));
  return { ...(managed ? describeFood(product, store) : product), available: product.available && !breadUnavailable && !zeroBlocked && possible(product.ingredients, true),
    ...(product.pizza && includedDough && hiddenOptions.has(includedDough.id) ? { pizza: { ...product.pizza,
      mealIncludedDough: { optionId: includedDough.id, priceCents: includedDough.priceCents } } } : {}),
    ...(product.sandwich && includedDough && hiddenOptions.has(includedDough.id) ? { sandwich: { ...product.sandwich,
      mealIncludedDough: { optionId: includedDough.id, priceCents: includedDough.priceCents } } } : {}),
    soldOut,
    ...(managed ? { baseIngredientIds: Object.keys(product.ingredients), ...(maxAvailable !== undefined && Number.isFinite(maxAvailable) ? { maxAvailable } : {}) } : {}),
    ...(product.groups ? { groups: product.groups.map(group => ({ ...group, optionIds: group.optionIds.filter(id => !hiddenOptions.has(id)) })) } : {}),
    pizzaRecipeSources: undefined, ingredients: {}, options: product.options.filter(option => !hiddenOptions.has(option.id)).map(option => ({ ...option,
      ...(option.pizza ? { pizza: { ...option.pizza, doughQuantity: undefined, doughQuantities: undefined } } : {}), ingredients: {},
      available: option.available !== false && optionPossible(option),
      ...(managed ? { ingredientIds: Object.keys(option.ingredients) } : {}) })) };
}


export function currentPriceCatalog(store: IndividualStore, goldenAllowed = false): PriceCatalog {
  const standalone = standaloneProductIds(store);
  return { managed: Boolean(store.menu), products: inventoryExtraProducts(store)
    .filter(product => goldenAllowed || !referencesGoldenProduct(product, store.products)).map(product => ({
    ...describeFood(product, store), ...(standalone && !standalone.has(product.id) ? { standaloneAvailable: false } : {})
  })) };
}

export function createOrderingCatalog(
  options: Pick<OrderingServiceOptions, "activateOrderCalendar" | "requireServiceCalendar">,
  now: () => Date,
  member: (state: State, actor: IndividualActor | null | undefined, storeId: string) => boolean
) {

  function ensureCalendar(state: State, store: IndividualStore, instant: number) {
    if (options.activateOrderCalendar && !store.orderSchedule) {
      const scoped = scopedAvailability(state, store.id);
      activateOrderCalendar(state, store, instant, scoped ? scoped.occupiedSlots.map(slot => slot.startsAt) : occupiedOrders(state, store.id).map(order => fulfillmentWindow(order).slotStartsAt));
    }
  }
  function remainingSlots(state: State, store: IndividualStore, instant: number) {
    if(options.requireServiceCalendar&&!store.orderSchedule?.services)return [];
    if(store.orderSchedule?.services)return windows(store,upcomingOrderSlots(state,store,instant),instant).normal;
    const scoped = scopedAvailability(state, store.id);
    function virtualLoad(slot:IndividualSlot, counts:Readonly<Record<string,number>>) {
      const start=Date.parse(slot.startsAt), end=slot.endsAt?Date.parse(slot.endsAt):start+1;
      return Object.entries(counts).reduce((sum,[id,n])=>{
        const match=/^plan-[nf]-(\d+)-(\d+)$/.exec(id);
        return sum+(match && Number(match[1])<end && Number(match[2])>start?n:0);
      },0);
    }
    if (scoped) return upcomingOrderSlots(state, store, instant).map(slot => {
      const range = scoped.coveredSlotRange;
      const covered = range && Date.parse(slot.startsAt) >= Date.parse(range.from) && Date.parse(slot.startsAt) <= Date.parse(range.through);
      if (!scoped.slotIds.has(slot.id) && !covered) throw orderingSelectionError();
      return { ...slot, capacity: Math.max(0, slot.capacity - (scoped.slotOccupancy[slot.id] ?? 0) - virtualLoad(slot,scoped.slotOccupancy)) };
    });
    const occupied = new Map<string, number>();
    for (const order of occupiedOrders(state, store.id)) {
      const { slotId } = fulfillmentWindow(order);
      occupied.set(slotId, (occupied.get(slotId) ?? 0) + 1);
    }
    const counts=Object.fromEntries(occupied);
    return upcomingOrderSlots(state, store, instant).map(slot => ({
      ...slot, capacity: Math.max(0, slot.capacity - (occupied.get(slot.id) ?? 0) - virtualLoad(slot,counts))
    }));
  }

  function priceDisplay(state: State, storeId: string, window?: PriceWindow, actor?: IndividualActor | null): IndividualStore {
    const catalog = visibleStore(state, getStore(state, storeId), actor, false, true);
    if (window && !window.firstOffer && now().getTime() < window.expiresAt) catalog.products = applyPriceCatalog(catalog.products, window.catalog);
    return catalog;
  }

  function visibleStore(state: State, store: OrderingState["stores"][string], actor?: IndividualActor | null, initializeCalendar = true, customerSurface = false): IndividualStore {
    const instant = now().getTime();
    if (initializeCalendar) ensureCalendar(state, store, instant);
    const operatorView = !customerSurface && member(state, actor, store.id);
    const { siteVisibility, operationalSettings, pendingCopySetup, cashAuthorization, ...visible } = copy(store);
    void cashAuthorization;
    void pendingCopySetup;
    void operationalSettings;
    if (operatorView) {
      const operatorStore = { ...visible, ...(state.__context?.ordersSuspended && !state.__context.restaurantAccess?.[store.id]?.card && { cashOnly: true as const }), ingredients: inventoryWithDoses(visible), reservedIngredients: ingredientsReserved(state, store.id), openingHours: store.orderSchedule?.days.map(day => ({
        weekday: day.weekday, windows: day.windows.map(({ startMinute, endMinute }) => ({ startMinute, endMinute }))
      })), configurationRevision: storeConfigurationVersion(store) };
      return store.orderSchedule ? {
        ...operatorStore, slots: remainingSlots(state, store, instant), protectedOrderDates: protectedOrderDates(state, store, instant)
      } : operatorStore;
    }
    if (siteVisibility?.hidden) fail("not_found", "Sede non disponibile.");
    const reserved = ingredientsReserved(state, store.id);
    const publicStore = visible;
    const rules = individualClassification(state, store.id, actor?.id);
    const restaurantAccess = state.__context?.restaurantAccess?.[store.id];
    if (rules.blacklist || (state.__context?.ordersSuspended && !restaurantAccess?.open)) publicStore.cashAllowed = false;
    if (restaurantAccess) {
      if (!restaurantAccess.published) fail("not_found", "Sede non disponibile.");
      publicStore.acceptingOrders &&= restaurantAccess.open;
      delete publicStore.acceptsSatispay;
      publicStore.checkoutCard = restaurantAccess.stripeAccount;
      publicStore.acceptingCards = restaurantAccess.open && restaurantAccess.card;
    }
    delete publicStore.simulatedCard;
    if (state.__context?.simulatedCardStores?.has(store.id)) {
      if (restaurantAccess?.open !== false) publicStore.simulatedCard = true;
      publicStore.acceptingCards = false;
      delete publicStore.acceptsSatispay;
      delete publicStore.checkoutCard;
    }
    delete publicStore.configurationRevision;
    publicStore.openingHours = store.orderSchedule?.days.map(day => ({
      weekday: day.weekday, windows: day.windows.map(({ startMinute, endMinute }) => ({ startMinute, endMinute }))
    }));
    delete publicStore.orderSchedule;
    delete publicStore.protectedOrderDates;
    if (publicStore.menu) { delete publicStore.menu.pizzaCatalog; delete publicStore.menu.sandwichBreadCatalog; }
    publicStore.ingredients = [];
    const products = inventoryExtraProducts(store);
    const standalone = standaloneProductIds(store);
    const hiddenProductIds = new Set(products.filter(product => !rules.goldenlist && referencesGoldenProduct(product, products)
      || store.outOfStockBehavior === "hide" && hasZeroStock(product.ingredients, store)).map(product => product.id));
    publicStore.products = products
      .filter(product => !hiddenProductIds.has(product.id))
      .map(product => publicProduct(product, store, reserved));
    if (store.outOfStockBehavior === "hide") for (const product of publicStore.products) {
      if (product.sandwich && product.soldOut) hiddenProductIds.add(product.id);
    }
    const described = products.map(product => describeFood(product, store));
    for (const meal of publicStore.products.filter(isCatalogBundle)) {
      const source = products.find(product => product.id === meal.id)!;
      const available = catalogBundleAvailable(source, described, store, reserved, hiddenProductIds);
      meal.available = meal.available && available;
      meal.soldOut = source.available && !available;
      if (store.outOfStockBehavior === "hide" && meal.soldOut) hiddenProductIds.add(meal.id);
      if (meal.meal) meal.meal = { ...meal.meal, steps: meal.meal.steps.map(step => ({ ...step,
        alternatives: step.alternatives.filter(alternative => !hiddenProductIds.has(alternative.productId)) })) };
    }
    publicStore.products = publicStore.products.filter(product => !hiddenProductIds.has(product.id));
    for (const product of publicStore.products) {
      if (standalone && !standalone.has(product.id)) product.standaloneAvailable = false;
      else delete product.standaloneAvailable;
      if (product.pairingProductIds) product.pairingProductIds = product.pairingProductIds.filter(id => !hiddenProductIds.has(id) && (!standalone || standalone.has(id)));
    }
    if (publicStore.menu) publicStore.menu.sections = publicStore.menu.sections.filter(section => section.hidden !== true)
      .map(section => ({ ...section, productIds: section.productIds.filter(id => !hiddenProductIds.has(id)) }))
      .filter(section => hiddenProductIds.size === 0 || section.productIds.length > 0);
    delete publicStore.plannedWindows;
    if(options.requireServiceCalendar&&!store.orderSchedule?.services){
      publicStore.slots=[]; publicStore.acceptingOrders=false; publicStore.openingHours=[];
      return publicStore;
    }
    if (store.operationalSettings?.planning?.enabled) {
      const proposed = windows(store,upcomingOrderSlots(state,store,instant),instant);
      publicStore.slots = proposed.normal;
      publicStore.plannedWindows = { flexible: proposed.flexible, discount: store.operationalSettings.planning.discount };
    } else {
      publicStore.slots = remainingSlots(state, store, instant);
      if(store.orderSchedule?.services)publicStore.plannedWindows={flexible:[],discount:0};
    }
    return publicStore;
  }

  return { ensureCalendar, remainingSlots, visibleStore, priceDisplay };
}
