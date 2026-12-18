import { editorialInputs, type createSiteEditor } from "../site-cms";
import { unit, importInput, importPreview, inventoryList, quantity, receiptSchema } from "../inventory-import";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { CallToolResult, ImageContent } from "@modelcontextprotocol/sdk/types.js";
import { isOrderingSubdomain, STORE_LOGO_IMAGE_TYPES, type IndividualActor, type MenuDraft, type PilotAnalyticsOverviewQuery, type StoreProfileInput, type StorePromotionMutation } from "@pizzaos/domain";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { ImageGenerationService } from "../image-generation/contract";
import { MENU_IMAGE_BODY_LIMIT, ownsMenuImages, validMenuImage, type MenuImages } from "../menu-images";
import type { OrderingService } from "../ordering-contract";
import { OrderingError } from "../ordering-error";
import { publishedMenuMutationSchema } from "../published-menu";
import { optimizeStoreLogo } from "../store-logo-image";
import type { StorePromotionsService } from "../store-promotions";
import type { MenuImportInput } from "./demo-contract";
import { MCP_PANEL_CAPABILITIES, MCP_SERVER_NAME, MCP_TOOL_NAMES, MCP_TOOLS, MCP_VERSION, type McpToolName } from "./registry";
import { draft, entryInput, generationInput, id, menuImport, outputs, palette, profileChanges, publication, revision, fingerprint, storeInput } from "./schema";
import { withMcpWrite } from "./write-context";
import { sandboxOrderSummary, sandboxQuote, sandboxSchema, type SandboxOrderOptions } from "./sandbox-orders";
import { DeliveryError } from "../delivery/delivery-service";
import { PilotAnalyticsError, type PilotAnalyticsService } from "../analytics";
import { analyticsOutput, analyticsProductsQuery, analyticsQuery } from "./analytics-schema";

export interface PizzaOsMcpOptions {
  editor?: ReturnType<typeof createSiteEditor>;
  resource: string;
  issuer: string;
  buildRevision?: string;
  verify(token: string): Promise<McpActor | null>;
  service: OrderingService;
  images?: MenuImages;
  generation?: ImageGenerationService;
  generationEnabled?: boolean;
  addressSearchEnabled?: boolean;
  offers?: StorePromotionsService;
  analytics?: Pick<PilotAnalyticsService, "overview">;
  orderingDomain?: string;
  sandboxOrders?: SandboxOrderOptions;
  fetch?: typeof globalThis.fetch;
}

const metadataPath = "/.well-known/oauth-protected-resource/mcp";
export const MCP_PUBLIC_ROUTES: ReadonlySet<string> = new Set(["/mcp", metadataPath]);
const scope = "pizzaos:mcp";
const confirmation = z.literal(true);
// Keep the base64 request below the shared MCP transport limit.
const LOGO_UPLOAD_LIMIT = 2 * 1024 * 1024;
const ok = { ok: true as const };
const photo = storeInput.extend({ imageId: id });
const promo = storeInput.extend({ promotionId: id });
const receipt = outputs.importReceipt.nullable();
const status = z.strictObject({ receipt });
const stockQuantity = quantity;
const stockInput = storeInput.extend({ ingredientId: id, expectedUnit: unit.optional(), expected: stockQuantity.nullable(), value: stockQuantity });
const stockOutput = storeInput.extend({ ingredientId: id, stock: stockQuantity, requestId: z.string().optional() });
const generationStatus = z.strictObject({ generation: outputs.generation.nullable() });
const preview = z.strictObject({ fingerprint, ingredients: menuImport.shape.ingredients, draft });

function unavailable(): never {
  throw new OrderingError("service_unavailable", "Questa capacità non è disponibile nella versione distribuita.");
}
function invalid(message: string): never { throw new OrderingError("invalid_input", message); }
function forbidden(): never { throw new OrderingError("forbidden", "Non hai i permessi per questa operazione sulla sede."); }
function defined<T>(value: T | undefined): T { return value ?? unavailable(); }
function assertRemote(value: boolean, acceptingOrders: boolean): asserts value {
  if (!value) throw new OrderingError("service_unavailable", acceptingOrders
    ? "Il sito cliente non mostra ancora gli ordini attivi con fasce prenotabili per il menu richiesto."
    : "La pagina cliente non mostra ancora la sede, il menu o i banner richiesti con ordini disattivati.");
}

function supported(options: PizzaOsMcpOptions, name: McpToolName) {
  const definition = MCP_TOOLS[name];
  if (definition.dependsOn === "analytics") return Boolean(options.analytics?.overview);
  if ((name === "store_sandbox_activate" || name === "storefront_sandbox_verify") && !options.service.sandbox) return false;
  if (name.startsWith("sandbox_") && (!options.service.sandbox || !options.sandboxOrders)) return false;
  if (name === "sandbox_rider_enable" && !options.sandboxOrders?.rider) return false;
  if (name.startsWith("menu_import_") && !options.service.demo) return false;
  if (name === "menu_update_published" && !options.service.menu?.updatePublished) return false;
  if (name.startsWith("inventory_import_") && !options.service.inventoryImport) return false;
  if (name === "inventory_set_stock" && !options.service.inventory) return false;
  if (name === "store_logo_upload" && (!options.service.demo || !options.images?.saveOriginal)) return false;
  if (name === "image_upload" && !options.images?.saveOriginal) return false;
  if (name === "image_generation_start" && options.generationEnabled === false) return false;
  if (name === "store_address_search" && options.addressSearchEnabled === false) return false;
  return !definition.dependsOn || Boolean(options[definition.dependsOn]);
}

const storefrontInput = storeInput.extend({ menuId: id, promotionIds: z.array(id).max(100) });
const storefrontOutput = storefrontInput.extend({ url: z.url() });
const storefrontSlot = z.object({ id, startsAt: z.iso.datetime({ offset: true }), capacity: z.int().positive() });

async function verifyStorefront(options: PizzaOsMcpOptions, state: Awaited<ReturnType<OrderingService["catalog"]>>,
  input: z.output<typeof storefrontInput>, acceptingOrders: boolean) {
  const domain = defined(options.orderingDomain);
  const host = state.orderingSubdomain;
  if (!isOrderingSubdomain(host)) invalid("Assegna il sottodominio della sede prima di verificare il sito.");
  const url = "https://" + host + "." + domain;
  const fetcher = options.fetch ?? globalThis.fetch;
  const base = "/api/pilot/v1/pilot";
  const catalogPath = base + "/stores/" + encodeURIComponent(input.storeId);
  const get = (path: string) => fetcher(url + path, { redirect: "error", cache: "no-store", signal: AbortSignal.timeout(6000) });
  const [page, site, catalog, offers] = await Promise.all([get("/"), get(base + "/ordering-site"), get(catalogPath), get(catalogPath + "/offers")]);
  await page.body?.cancel();
  assertRemote(page.ok && (page.headers.get("content-type") ?? "").includes("text/html") && site.ok && catalog.ok && offers.ok, acceptingOrders);
  const resolved = z.object({ storeId: id }).safeParse(await site.json());
  const menu = z.object({ id, acceptingOrders: z.literal(acceptingOrders), menu: z.object({ id }),
    slots: z.array(z.object({ ...storefrontSlot.shape, capacity: z.int().nonnegative() })).optional(),
    acceptingCards: z.boolean().optional(),
    products: z.array(z.object({ available: z.boolean(), standaloneAvailable: z.boolean().optional(), soldOut: z.boolean().optional() })).optional()
  }).safeParse(await catalog.json());
  const banners = z.array(z.object({ id, inHome: z.boolean() })).safeParse(await offers.json());
  assertRemote(resolved.success && resolved.data.storeId === input.storeId && menu.success
    && menu.data.id === input.storeId && menu.data.menu.id === input.menuId && banners.success
    && input.promotionIds.every(item => banners.data.some(banner => banner.id === item && banner.inHome)), acceptingOrders);
  const slots = (menu.data.slots ?? []).filter(slot => slot.capacity > 0);
  assertRemote(!acceptingOrders || slots.length > 0 && Boolean(menu.data.products?.some(product =>
    product.available && product.standaloneAvailable !== false && !product.soldOut)), acceptingOrders);
  return { url, ...input, slots, acceptingCards: menu.data.acceptingCards ?? null };
}

type McpActor = IndividualActor & { mcpStoreId?: string; editorial?: boolean };

export function makePizzaOsMcpServer(options: PizzaOsMcpOptions, actor: McpActor, request?: Pick<FastifyRequest, "id" | "log">) {
  const server = new McpServer({ name: MCP_SERVER_NAME, version: MCP_VERSION });
  const { service, images, generation, offers, analytics } = options;
  const menu = () => defined(service.menu);
  const demo = () => defined(service.demo);
  const media = () => defined(images);
  const session = async () => {
    const current = await service.session(actor);
    const storeId = actor.mcpStoreId;
    if (!storeId) return current;
    return { ...current, superadmin: false, storeIds: current.storeIds.includes(storeId) ? [storeId] : [] };
  };
  function register<S extends z.ZodObject, O extends z.ZodObject>(name: McpToolName, inputSchema: S, outputSchema: O,
    handle: (args: z.output<S>, permissions: Awaited<ReturnType<typeof session>>) => Promise<object>, imageResult?: (args: z.output<S>) => Promise<ImageContent>) {
    const definition = MCP_TOOLS[name];
    server.registerTool(name, { description: definition.description, inputSchema: inputSchema as z.ZodObject, outputSchema: outputSchema as z.ZodObject,
      annotations: { readOnlyHint: !definition.mutates, openWorldHint: name === "site_publish" || name === "site_image_upload" || name === "storefront_verify" || name === "storefront_sandbox_verify" || name === "store_sandbox_activate" || name === "sandbox_order_pay" || name === "store_address_search" || name === "image_generation_start" } },
    async (raw: unknown): Promise<CallToolResult> => {
      let stockTarget: { storeId: string; ingredientId: string } | undefined;
      const traceStock = (code: string) => {
        if (stockTarget && request) {
          request.log.info({ operation: "inventory_set_stock", code, requestId: request.id, actorId: actor.id, ...stockTarget });
        }
      };
      try {
        const input = inputSchema.parse(raw);
        if (name === "inventory_set_stock") {
          const { storeId, ingredientId } = stockInput.parse(input);
          stockTarget = { storeId, ingredientId };
        }
        const permissions = await session();
        if (!permissions.superadmin && (!permissions.storeIds.length || definition.permission === "superadmin")) forbidden();
        const storeId = "storeId" in input && typeof input.storeId === "string" ? input.storeId : undefined;
        if (definition.scope === "store" && !permissions.superadmin && (!storeId || !permissions.storeIds.includes(storeId))) forbidden();
        if (!supported(options, name)) unavailable();
        const run = async () => {
          const output = await handle(input, permissions);
          traceStock("committed");
          const structuredContent = JSON.parse(JSON.stringify(output)) as Record<string, unknown>;
          const content = imageResult ? [await imageResult(input)] : [{ type: "text" as const, text: JSON.stringify(structuredContent) }];
          return { content, structuredContent };
        };
        return definition.mutates && storeId
          ? await withMcpWrite({ actorId: actor.id, storeId, creating: name === "store_create", updatePublished: name === "menu_update_published" }, run)
          : await run();
      } catch (error) {
        const failure = error instanceof OrderingError || error instanceof DeliveryError || error instanceof PilotAnalyticsError ? { code: error.code, message: error.message }
          : error instanceof z.ZodError ? { code: "invalid_input", message: "Controlla i dati dello strumento." }
          : { code: "service_unavailable", message: "Esito non verificabile. Rileggi lo stato prima di riprovare." };
        traceStock(failure.code);
        const details = name === "inventory_set_stock" && request ? { ...failure, requestId: request.id } : failure;
        return { isError: true, content: [{ type: "text" as const, text: JSON.stringify(details) }] };
      }
    });
  }

  const editor = actor.editorial === true && !actor.mcpStoreId ? options.editor : undefined;
  if (editor) {
    const state = z.strictObject({ draftRevision: revision, publishedRevision: revision });
    register("site_read", editorialInputs.read, state.extend({ revision, content: z.record(z.string(), z.json()) }),
      input => editor.read(actor.email, input));
    register("site_history", editorialInputs.history, z.strictObject({
      history: z.array(z.strictObject({ revision, createdAt: z.string() })), historyCursor: revision.optional(),
    }), input => editor.history(actor.email, input));
    register("site_save", editorialInputs.save, state, input => editor.save(actor.email, input));
    register("site_restore", editorialInputs.restore, state, input => editor.restore(actor.email, input));
    register("site_publish", editorialInputs.publish, state, input => editor.publish(actor.email, input));
    register("site_image_upload", editorialInputs.image, z.strictObject({ url: z.string() }), input => editor.image(actor.email, input));
  }

  register("capabilities", z.strictObject({ storeId: id.optional() }), z.looseObject({ version: z.string(), tools: z.array(z.json()), panel: z.array(z.string()) }),
    async (input, current) => {
      const allowed = Boolean(input.storeId && (current.superadmin || current.storeIds.includes(input.storeId)));
      if (input.storeId && !allowed) forbidden();
      const store = input.storeId && allowed ? await service.catalog(input.storeId, actor) : undefined;
      return { version: MCP_VERSION, buildRevision: options.buildRevision ?? null, environment: "test",
        tools: MCP_TOOL_NAMES.filter(name => editor || MCP_TOOLS[name].dependsOn !== "editor").map(name => ({
          name, permission: MCP_TOOLS[name].permission,
          available: supported(options, name) && (current.superadmin || MCP_TOOLS[name].permission === "operator")
            && !(store?.acceptingOrders && !name.startsWith("sandbox_") && name !== "menu_update_published" && !name.startsWith("inventory_")
              && MCP_TOOLS[name].scope === "store" && MCP_TOOLS[name].mutates)
        })), panel: MCP_PANEL_CAPABILITIES };
    });
  async function analyticsReport(
    query: Omit<PilotAnalyticsOverviewQuery, "scope">,
    outputSchema: z.ZodObject,
    detail?: "products" | "workload" | "forecast",
  ) {
    if (!analytics?.overview) return unavailable();
    const report = await analytics.overview(actor, { ...query, scope: "store" }, "agent");
    if (report.scope !== "store" || report.storeIds.length !== 1 || report.storeIds[0] !== query.storeId
      || detail && report[detail].some(row => row.storeId !== query.storeId)) return unavailable();
    const forecast = detail === "forecast" ? report.forecast.filter(row => row.localDate >= report.fromDate && row.localDate <= report.throughDate) : undefined;
    const output = outputSchema.safeParse({ ...report, storeId: query.storeId, ...(forecast ? { forecast } : {}) });
    if (!output.success) return unavailable();
    return output.data;
  }

  register("analytics_sales_summary", analyticsQuery, analyticsOutput.sales,
    input => analyticsReport(input, analyticsOutput.sales));
  register("analytics_product_performance", analyticsProductsQuery, analyticsOutput.products,
    input => analyticsReport(input, analyticsOutput.products, "products"));
  register("analytics_workload", analyticsQuery, analyticsOutput.workload,
    input => analyticsReport(input, analyticsOutput.workload, "workload"));
  register("analytics_forecast", analyticsQuery, analyticsOutput.forecast,
    input => analyticsReport(input, analyticsOutput.forecast, "forecast"));
  register("store_search", z.strictObject({ query: z.string().max(200).default("") }), z.strictObject({ stores: z.array(outputs.store) }),
    async ({ query }, current) => {
      const key = query.trim().toLocaleLowerCase("it-IT");
      const stores = (await service.stores(actor)).filter(item => current.superadmin || current.storeIds.includes(item.id))
        .filter(item => [item.id, item.name, item.orderingSubdomain].some(value => value?.toLocaleLowerCase("it-IT").includes(key)))
        .slice(0, 100).map(({ id, name, acceptingOrders, orderingSubdomain, configurationRevision }) =>
          ({ id, name, acceptingOrders, orderingSubdomain, configurationRevision }));
      return { stores };
    });
  register("store_read", storeInput, outputs.store, ({ storeId }) => service.catalog(storeId, actor));
  register("store_address_search", storeInput.extend({ query: z.string().min(5).max(200) }), z.strictObject({ candidates: z.array(z.strictObject({ address: z.string(), confirmation: z.string() })) }),
    async ({ storeId, query }) => ({ candidates: await service.searchStoreAddresses(actor, storeId, query) }));
  register("store_create", storeInput.extend({ name: z.string().min(1).max(200), palette, addressConfirmation: z.string().min(1).max(4044).optional() }), outputs.store,
    ({ storeId, name, palette, addressConfirmation }) => service.saveStore(actor, {
      id: storeId, name, clientPalette: palette, acceptingOrders: false, latitude: 0, longitude: 0,
      deliveryBands: [], ingredients: [], products: [], slots: []
    }, addressConfirmation));
  register("store_profile_save", storeInput.extend({
    configurationRevision: fingerprint, changes: profileChanges, addressConfirmation: z.string().min(1).max(4044).optional(),
    confirmSubdomain: confirmation.optional()
  }), outputs.store, async ({ storeId, changes, configurationRevision, addressConfirmation, confirmSubdomain }) => {
    if (changes.orderingSubdomain !== undefined) {
      if (actor.mcpStoreId) forbidden();
      if (!confirmSubdomain) invalid("Conferma esplicitamente il sottodominio.");
    }
    const current = await service.catalog(storeId, actor);
    const { id, name, latitude, longitude, acceptingOrders, deliveryBands, timeZone, contactPhone, contactEmail } = current;
    const slots = current.orderSchedule ? [] : current.slots.map(({ id, startsAt, capacity }) => ({ id, startsAt, capacity }));
    const input: StoreProfileInput = { id, name, latitude, longitude, acceptingOrders, deliveryBands, slots, configurationRevision,
      ...(timeZone !== undefined ? { timeZone } : {}),
      ...(contactPhone !== undefined ? { contactPhone } : {}),
      ...(contactEmail !== undefined ? { contactEmail } : {}),
      ...changes };
    return defined(service.profile).save(actor, input, addressConfirmation);
  });
  register("store_logo_upload", storeInput.extend({
    mimeType: z.enum(STORE_LOGO_IMAGE_TYPES),
    base64: z.base64().max(Math.ceil(LOGO_UPLOAD_LIMIT / 3) * 4),
    authorized: confirmation
  }), outputs.image, async ({ storeId, mimeType, base64 }) => {
    const bytes = Buffer.from(base64, "base64");
    if (bytes.length > LOGO_UPLOAD_LIMIT) invalid("Scegli un logo PNG, JPEG o WebP valido, fino a 2 MiB.");
    const optimized = await optimizeStoreLogo({ type: mimeType, bytes });
    if (!optimized) invalid("Scegli un logo PNG, JPEG o WebP valido, fino a 2 MiB.");
    const bucket = media();
    if (!bucket.saveOriginal) unavailable();
    // Release the store transaction before writing private media through the shared pool.
    await demo().withStore(actor, storeId, async () => undefined);
    const imageId = await bucket.saveOriginal(storeId, optimized);
    return { imageId };
  });
  register("store_operator_grant", storeInput.extend({ email: z.email().max(254), confirm: confirmation }), outputs.status,
    async ({ storeId, email }) => { await service.invite(actor, storeId, email); return ok; });
  register("inventory_read", storeInput, inventoryList, async ({ storeId }) => {
    const store = await service.catalog(storeId, actor);
    return { ingredients: store.ingredients.map(({ id, name, stock, unit }) => ({ id, name, stock, unit: unit ?? "pz" })) };
  });
  register("inventory_import_preview", importInput, importPreview, input => defined(service.inventoryImport).preview(actor, input));
  register("inventory_import_apply", importInput.extend({ fingerprint, confirm: confirmation }), receiptSchema,
    async ({ fingerprint, confirm, ...input }) => {
      if (!confirm) invalid("Conferma richiesta.");
      return defined(service.inventoryImport).apply(actor, input, fingerprint);
    });
  register("inventory_import_status", storeInput.extend({ requestId: id }), z.object({ receipt: receiptSchema.nullable() }),
    async ({ storeId, requestId }) => ({ receipt: await defined(service.inventoryImport).status(actor, storeId, requestId) }));
  register("inventory_set_stock", stockInput, stockOutput, async ({ storeId, ingredientId, expectedUnit, expected, value }) => {
    const saved = await defined(service.inventory).save(actor, storeId, {
      updates: [{ ingredientId, expectedUnit, changes: { stock: { expected, value } } }],
      creations: [],
    });
    const stock = saved.ingredients.find(ingredient => ingredient.id === ingredientId)?.stock;
    if (typeof stock !== "number") unavailable();
    return { storeId, ingredientId, stock, ...(request ? { requestId: request.id } : {}) };
  });
  register("menu_read", storeInput, outputs.workspace, ({ storeId }) => menu().workspace(actor, storeId));
  register("menu_update_published", publishedMenuMutationSchema.extend(storeInput.shape), outputs.workspace,
    ({ storeId, ...mutation }) => defined(menu().updatePublished)(actor, storeId, mutation));

  async function checkDraftImages(storeId: string, value: MenuDraft) {
    const { pizzaCatalog } = value;
    const ids = new Set([...value.products, ...pizzaCatalog?.tastes ?? [], ...pizzaCatalog?.formulas ?? []].flatMap(item => item.imageId ?? []));
    if (ids.size && !await ownsMenuImages(media(), storeId, [...ids])) invalid("La foto non appartiene alla sede.");
  }
  register("menu_import_preview", menuImport, preview, async input => {
    const value = input as unknown as MenuImportInput;
    await checkDraftImages(input.storeId, value.draft);
    return demo().preview(actor, value);
  });
  register("menu_import_apply", menuImport.extend({ fingerprint }), outputs.importReceipt, async ({ fingerprint, ...input }) => {
    const value = input as unknown as MenuImportInput;
    await checkDraftImages(input.storeId, value.draft);
    return demo().apply(actor, value, fingerprint);
  });
  register("menu_import_status", storeInput.extend({ requestId: id }), status,
    async ({ storeId, requestId }) => ({ receipt: await demo().status(actor, storeId, requestId) }));

  register("image_upload", storeInput.extend({
    contentType: z.enum(["image/jpeg", "image/png", "image/webp"]),
    base64: z.base64().max(Math.ceil(MENU_IMAGE_BODY_LIMIT / 3) * 4), authorized: confirmation
  }), outputs.image, async ({ storeId, contentType, base64 }) => {
    const bytes = Buffer.from(base64, "base64");
    if (bytes.length > MENU_IMAGE_BODY_LIMIT || !await validMenuImage({ type: contentType, bytes })) invalid("Scegli una foto JPEG, PNG o WebP valida, fino a 2 MB.");
    const bucket = media();
    if (!bucket.saveOriginal) unavailable();
    const saveOriginal = bucket.saveOriginal.bind(bucket);
    const imageId = await demo().withStore(actor, storeId, () => saveOriginal(storeId, { type: contentType, bytes }));
    return { imageId };
  });
  register("image_read", photo, outputs.image, async ({ imageId }) => ({ imageId }), async ({ storeId, imageId }) => {
    await menu().imageAccess(actor, storeId, imageId);
    const image = await media().get(storeId, imageId);
    if (!image) throw new OrderingError("not_found", "Foto non trovata.");
    return { type: "image", mimeType: image.type, data: image.bytes.toString("base64") };
  });
  register("image_generation_start", generationInput, outputs.generation, ({ storeId, ...input }) =>
    demo().withStore(actor, storeId, () => defined(generation).start(actor, storeId, input)));
  register("image_generation_read", storeInput.extend({ requestId: z.uuid() }), outputs.generation,
    ({ storeId, requestId }) => defined(generation).get(actor, storeId, requestId));
  register("image_generation_latest", entryInput, generationStatus, async ({ storeId, draftId, productId }) =>
    ({ generation: await defined(generation).latest(actor, storeId, draftId, productId) }));
  register("menu_photo_apply", entryInput.extend({ revision, imageId: id }), outputs.workspace, async input => {
    const current = await menu().workspace(actor, input.storeId);
    const saved = current.drafts.find(value => value.id === input.draftId);
    if (!saved) throw new OrderingError("not_found", "Bozza non trovata.");
    const entry = saved.pizzaCatalog?.tastes.find(item => item.id === input.productId)
      ?? saved.pizzaCatalog?.formulas.find(item => item.id === input.productId)
      ?? saved.products.find(item => item.id === input.productId);
    if (!entry) throw new OrderingError("not_found", "Prodotto non trovato.");
    entry.imageId = input.imageId;
    await checkDraftImages(input.storeId, saved);
    return menu().saveDraft(actor, input.storeId, input.revision, saved);
  });

  register("promotion_list", storeInput, z.strictObject({ items: z.array(outputs.promotion), homeOrder: z.array(id) }),
    ({ storeId }) => defined(offers).adminList(actor, storeId, "public"));
  register("promotion_create", storeInput.extend({ requestId: id, kind: z.literal("category").optional() }), outputs.promotion,
    ({ storeId, requestId, kind }) => defined(offers).create(actor, storeId, { requestId, ...(kind ? { kind } : {}) }, "public"));
  const change = <S extends z.ZodType>(value: S) => z.strictObject({ expected: value, value }).optional();
  register("promotion_save", promo.extend({ changes: z.strictObject({
    title: change(z.string()), caption: change(z.string()), description: change(z.string()), productId: change(z.string()), categoryId: change(id.nullable()),
    imageId: change(id.nullable()), imagePosition: change(z.strictObject({ x: z.number(), y: z.number() })),
    offer: change(z.strictObject({ kind: z.enum(["price", "percent", "fixed"]), value: z.int() })),
    startsAt: change(z.string().nullable()), endsAt: change(z.string().nullable()), inHome: change(z.boolean())
  }) }), outputs.promotion, ({ storeId, promotionId, changes }) => defined(offers).save(actor, storeId, promotionId, { changes } as StorePromotionMutation, "public"));
  register("promotion_publish", promo.extend({ revision, confirm: confirmation }), outputs.promotion,
    ({ storeId, promotionId, revision }) => defined(offers).publish(actor, storeId, promotionId, { revision }, "public"));
  register("menu_publication_preview", publication, z.strictObject({ promotions: z.array(z.strictObject({ id, title: z.string() })), promotionRevision: z.string() }),
    ({ storeId, revision, draftId }) => withMcpWrite({ actorId: actor.id, storeId }, () => menu().previewPublication(actor, storeId, revision, draftId)));
  register("menu_publish", publication.extend({ promotionRevision: z.string().optional(), confirm: confirmation }), outputs.workspace,
    ({ storeId, revision, draftId, promotionRevision }) => menu().publish(actor, storeId, revision, draftId, promotionRevision));
  register("storefront_verify", storefrontInput, storefrontOutput.extend({ acceptingOrders: z.literal(false) }), async input => {
    const { url } = await verifyStorefront(options, await service.catalog(input.storeId, actor), input, false);
    return { ...input, url, acceptingOrders: false };
  });
  register("store_sandbox_activate", storefrontInput.extend({ configurationRevision: fingerprint, confirm: confirmation }), outputs.store,
    async ({ configurationRevision, storeId, menuId, promotionIds }) => {
      const input = { storeId, menuId, promotionIds };
      const current = await service.catalog(storeId, actor);
      if (current.configurationRevision !== configurationRevision || current.menu?.id !== input.menuId) {
        throw new OrderingError("revision_conflict", "La configurazione o il menu pubblicato è cambiato. Rileggi la sede.");
      }
      if (current.acceptingOrders) forbidden();
      await verifyStorefront(options, current, input, false);
      return defined(service.sandbox).activate(actor, {
        ...input, configurationRevision
      });
    });
  register("storefront_sandbox_verify", storefrontInput, storefrontOutput.extend({
    acceptingOrders: z.literal(true), slots: z.array(storefrontSlot).min(1), acceptingCards: z.boolean().nullable()
  }), async input => ({
    ...await verifyStorefront(options, await service.catalog(input.storeId, actor), input, true), acceptingOrders: true
  }));

  const sandbox = () => defined(service.sandbox);
  const sandboxOptions = () => defined(options.sandboxOrders);
  async function testIdentity(role: "customer" | "rider") {
    const identity = await sandboxOptions()[role]?.();
    if (!identity) throw new OrderingError("service_unavailable", "Configura l’account di prova dedicato per il ruolo richiesto.");
    const permissions = await service.session(identity);
    if (actor.id === identity.id || permissions.superadmin || permissions.storeIds.length) forbidden();
    return identity;
  }
  async function trialOrder(storeId: string, requestId: string) {
    const customer = await testIdentity("customer");
    const order = await sandbox().order(actor, customer, { storeId, requestId });
    if (!order) throw new OrderingError("not_found", "Prova ordine non trovata.");
    return { customer, order };
  }
  const { quote, checkout, read, pay, advance, rider } = sandboxSchema;
  register("sandbox_order_quote", quote.input, quote.output, async ({ storeId, cart }) =>
    sandboxQuote(await service.quote({ ...cart, storeId }, await testIdentity("customer"))));
  register("sandbox_order_checkout", checkout.input, checkout.output, async ({ storeId, requestId, cart, method, fingerprint }) => {
    if (method === "cash" && cart.mode === "delivery") invalid("La prova di consegna richiede il pagamento con carta.");
    const customer = await testIdentity("customer");
    const order = await sandbox().checkout(actor, customer, { storeId, requestId }, {
      cart: { ...cart, storeId }, fingerprint, method, phone: sandboxOptions().phone
    });
    return { order: sandboxOrderSummary(order) };
  });
  register("sandbox_order_read", read.input, read.output, async key => {
    const customer = await testIdentity("customer");
    const order = await sandbox().order(actor, customer, key);
    if (!order) return { order: null };
    const seenByCustomer = (await service.orders(customer, undefined, key.storeId)).find(item => item.id === order.id);
    const observed = seenByCustomer && seenByCustomer.revision >= order.revision ? seenByCustomer : undefined;
    const summary = sandboxOrderSummary(observed ?? order, observed?.status);
    if (order.cart.mode === "delivery") {
      const current = await sandboxOptions().delivery.dispatchOptions(actor, order.id);
      summary.assignment = current.assignment;
    }
    return { order: summary };
  });
  register("sandbox_order_pay", pay.input, pay.output, async ({ storeId, requestId }) => {
    const { customer, order } = await trialOrder(storeId, requestId);
    if (order.method !== "card" || order.quote.totalCents === 0) invalid("La prova non ha un pagamento Stripe da confermare.");
    if (order.payment === "paid" && order.providerIntentId) return { order: sandboxOrderSummary(order) };
    const current = (await service.reconcile(customer, order.id)).order;
    if (current.payment === "paid" && current.providerIntentId) return { order: sandboxOrderSummary(current) };
    if (current.status !== "pending_payment" || !current.providerIntentId) {
      throw new OrderingError("payment_unresolved", "Il tentativo Stripe della prova non è disponibile. Rileggi prima di riprovare.");
    }
    await sandboxOptions().confirmPayment(current);
    const reconciled = (await service.reconcile(customer, order.id)).order;
    if (reconciled.payment !== "paid") throw new OrderingError("payment_unresolved", "La conferma Stripe è in verifica. Rileggi la prova.");
    return { order: sandboxOrderSummary(reconciled) };
  });
  register("sandbox_rider_enable", rider.input, rider.output, async ({ storeId, email, name }) => {
    const identity = await testIdentity("rider");
    if (email.toLowerCase() !== identity.email.toLowerCase()) forbidden();
    const enabled = await sandboxOptions().delivery.inviteRider(actor, storeId, identity.email, name, true);
    return { riderId: enabled.id, active: enabled.active };
  });
  register("sandbox_order_advance", advance.input, advance.output, async ({ storeId, requestId, revision, action, riderId, expectedAssignment }) => {
    const { customer, order } = await trialOrder(storeId, requestId);
    let transition: import("@pizzaos/domain").IndividualAction;
    let assignedIdentity: IndividualActor | undefined;
    if (action === "dispatch") {
      if (!riderId || expectedAssignment === undefined) invalid("Indica il rider di prova e l’assegnazione attesa.");
      const identity = await testIdentity("rider");
      const riders = await sandboxOptions().delivery.riders(actor, storeId);
      if (!riders.some(item => item.id === riderId && item.active && item.email.toLowerCase() === identity.email.toLowerCase())) forbidden();
      transition = { action, riderId, expectedAssignment };
    } else {
      if (riderId !== undefined || expectedAssignment !== undefined) invalid("Indica il rider soltanto per la partenza.");
      if (action === "complete" && order.cart.mode === "delivery") assignedIdentity = await testIdentity("rider");
      transition = { action };
    }
    const updated = await sandbox().advance(actor, customer, { storeId, requestId }, revision, transition, assignedIdentity);
    return { order: sandboxOrderSummary(updated) };
  });
  return server;
}

export function registerPizzaOsMcp(app: FastifyInstance, options: PizzaOsMcpOptions) {
  const resource = new URL(options.resource);
  const metadata = new URL(metadataPath, resource);
  app.get(metadataPath, async (_request, reply) => reply.header("cache-control", "no-store").send({
    resource: resource.href, authorization_servers: [options.issuer], scopes_supported: [scope],
    bearer_methods_supported: ["header"], resource_name: "PizzaOS"
  }));
  app.route({
    method: ["POST", "GET", "DELETE"], url: resource.pathname, bodyLimit: 3 * 1024 * 1024,
    async handler(request, reply) {
      reply.header("cache-control", "no-store");
      if (request.headers.origin && request.headers.origin !== resource.origin && request.headers.origin !== options.issuer) {
        return reply.code(403).send({ code: "forbidden", message: "Origine MCP non consentita." });
      }
      const token = request.headers.authorization?.match(/^Bearer ([^\s,]+)$/i)?.[1];
      const actor = token ? await options.verify(token) : null;
      if (!actor) return reply.header("www-authenticate", 'Bearer resource_metadata="' + metadata.href + '", scope="' + scope + '"')
        .code(401).send({ code: "unauthorized", message: "Collega il tuo account PizzaOS." });
      const permissions = await options.service.session(actor);
      if (!permissions.superadmin && !permissions.storeIds.length) return reply.code(403).send({ code: "forbidden", message: "Accesso PizzaOS operatore richiesto." });
      const headers = new Headers();
      for (const key of ["accept", "content-type", "mcp-protocol-version", "mcp-session-id"]) {
        const value = request.headers[key];
        if (typeof value === "string") headers.set(key, value);
      }
      const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      const server = makePizzaOsMcpServer(options, actor, request);
      try {
        await server.connect(transport);
        const input = new Request(resource, { method: request.method, headers });
        const response = await transport.handleRequest(input, { parsedBody: request.body });
        response.headers.forEach((value, name) => reply.header(name, value));
        return reply.code(response.status).send(response.body ? Buffer.from(await response.arrayBuffer()) : undefined);
      } finally { await server.close(); }
    }
  });
}
