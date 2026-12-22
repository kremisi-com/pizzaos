import { orderingSubdomainForHost, type IndividualActor, type IndividualCart, type IndividualStore } from "@pizzaos/domain";
import type { OrderingService } from "../../ordering-contract";
import { OrderingError } from "../../ordering-error";
import type { AssistedMenu, AssistedStore, PrepareAssistedCart } from "./contract";
import type { createAssistedCartRepository } from "./repository";

interface AssistedOrderingOptions {
  service: Pick<OrderingService, "stores" | "catalog" | "assistedProducts">;
  repository: ReturnType<typeof createAssistedCartRepository>;
  domain: string;
  storeIds: ReadonlySet<string> | "all";
}

const unavailable = () => new OrderingError("not_found", "Sede non disponibile per gli ordini assistiti.");

export function createAssistedOrdering({ service, repository, domain, storeIds }: AssistedOrderingOptions) {
  const enabled = (storeId: string) => storeIds === "all" || storeIds.has(storeId);

  function location(store: IndividualStore): AssistedStore | undefined {
    const hostname = `${store.orderingSubdomain}.${domain}`;
    if (!enabled(store.id) || !store.orderingSubdomain || orderingSubdomainForHost(hostname, domain) !== store.orderingSubdomain) return;
    return { id: store.id, name: store.name, address: store.address, url: `https://${hostname}/ordina` };
  }

  async function catalog(storeId: string, requireOrdering = true) {
    if (!enabled(storeId)) throw unavailable();
    const store = await service.catalog(storeId, null);
    const site = location(store);
    if (!site || (requireOrdering && (!store.acceptingOrders || !store.menu))) throw unavailable();
    return { store, site };
  }

  function publishedProducts(store: IndividualStore) {
    const listed = new Set(store.menu?.sections.filter(section => !section.hidden).flatMap(section => section.productIds));
    const components = new Set(store.products.filter(product => listed.has(product.id)).flatMap(product => [
      ...(product.meal?.included?.map(item => item.productId) ?? []),
      ...(product.meal?.steps.flatMap(step => step.alternatives.map(item => item.productId)) ?? []),
    ]));
    return store.products.filter(item => listed.has(item.id) || components.has(item.id))
      .map(({ id, name, description, priceCents, available, allergens, options, groups, standaloneAvailable, pizza, sandwich,
        meal, baseIngredientIds, foodIngredients }) => ({
        id, name, description, priceCents, available, allergens, options, groups, pizza, sandwich, meal, baseIngredientIds,
        foodIngredients, ...(!listed.has(id) || standaloneAvailable === false ? { standaloneAvailable: false } : {}),
      }));
  }

  return {
    enabled, catalog,
    async search(query: string) {
      const search = query.trim().toLocaleLowerCase("it");
      return (await service.stores(null)).flatMap(store => {
        const site = location(store);
        return site && store.acceptingOrders && store.menu && `${site.name} ${site.address ?? ""}`.toLocaleLowerCase("it").includes(search) ? [site] : [];
      }).slice(0, 30);
    },
    async menu(storeId: string): Promise<AssistedMenu> {
      const { store, site } = await catalog(storeId);
      return {
        store: site, products: publishedProducts(store),
        slots: store.slots.filter(slot => slot.capacity > 0).map(({ id, startsAt, endsAt, timeZone,service }) => ({ id, startsAt, endsAt, timeZone,...(service?{service}:{}) })),
        deliveryAvailable: store.deliveryBands.length > 0, allergenNotice: store.publicInformation?.allergenNotice,
      };
    },
    async prepare(actor: IndividualActor, input: PrepareAssistedCart) {
      const previous = await repository.find(actor.id, input);
      const { store, site } = await catalog(input.storeId, !previous);
      if (previous) return receipt(previous, site.url);
      if (input.mode === "delivery" && !store.deliveryBands.length) {
        throw new OrderingError("outside_delivery_area", "Questa sede offre il ritiro.");
      }
      const products = new Map(publishedProducts(store).map(product => [product.id, product]));
      if (input.lines.some(line => {
        const product = products.get(line.productId);
        return !product?.available || product.standaloneAvailable === false
          || line.mealSelections?.some(choice => !products.has(choice.productId));
      })) throw new OrderingError("product_unavailable", "Alcuni prodotti non sono disponibili nel menu pubblicato.");

      const cart: IndividualCart = {
        storeId: input.storeId, mode: input.mode, slotId: input.slotId ?? null, notes: "",
        lines: input.lines.map(({ mealSelections, ...line }) => ({
          ...line, notes: "", ...(mealSelections ? { mealSelections: mealSelections.map(choice => ({ ...choice, notes: "" })) } : {}),
        })),
      };
      if (!service.assistedProducts) throw unavailable();
      const { subtotalCents, lines } = await service.assistedProducts(actor, cart);
      const summary = await repository.save(actor.id, input, {
        cart, subtotalCents, currency: "EUR", lines: lines.map(({ productId, name, quantity, unitCents, optionIds }) => ({ productId, name, quantity, unitCents, optionIds })),
      });
      return receipt(summary, site.url);
    },
    async cart(actor: IndividualActor, storeId: string, cartId: string) {
      if (!enabled(storeId)) throw unavailable();
      const saved = await repository.read(actor.id, storeId, cartId);
      if (!saved) throw unavailable();
      return saved;
    },
    read: repository.read,
  };
}

function receipt({ id, expiresAt, currency, subtotalCents, lines }: import("@pizzaos/domain").AssistedCartPreview, storefront: string) {
  return { id, expiresAt, currency, subtotalCents, lines, url: `${storefront}/carrello/assistito/${id}` };
}
