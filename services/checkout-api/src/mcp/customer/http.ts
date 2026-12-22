import type { IndividualActor } from "@pizzaos/domain";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { OrderingError } from "../../ordering-error";
import { customerMcpMetadataPath, customerMcpScope, type AssistedCartReceipt, type AssistedMenu, type AssistedStore, type PrepareAssistedCart } from "./contract";
import type { CustomerTransactions } from "./transactions";
import { transactions } from "./transaction-contract";
import { customerScopes, type CustomerActor } from "./permissions";
import { CUSTOMER_MCP_TOOLS, type CustomerMcpToolName } from "./registry";

const id = z.string().min(1).max(200);
const quantity = z.int().min(1).max(100);
const line = z.strictObject({
  productId: id, quantity, kind: z.enum(["product", "pizza_taste", "pizza_formula"]).optional(),
  optionIds: z.array(id).max(100).default([]),
  selections: z.array(z.strictObject({ optionId: id, quantity })).max(100).optional(),
  mealSelections: z.array(z.strictObject({
    stepId: id, productId: id, removedIngredientIds: z.array(id).max(100).default([]),
    quantity: quantity.optional(), doughOptionId: id.optional()
  })).max(100).optional(),
});
const prepare = z.strictObject({
  requestId: z.uuid(), storeId: id, mode: z.enum(["pickup", "delivery"]), slotId: id.optional(),
  lines: z.array(line).min(1).max(100),
});
const store = z.strictObject({ id, name: z.string(), address: z.string().optional(), url: z.url() });
const receipt = z.strictObject({
  id: z.uuid(), url: z.url(), expiresAt: z.iso.datetime(), currency: z.literal("EUR"), subtotalCents: z.int().nonnegative(),
  lines: z.array(z.strictObject({ productId: id, name: z.string(), quantity: z.int(), unitCents: z.int(), optionIds: z.array(id) })),
});

export interface CustomerMcpOptions {
  resource: string;
  issuer: string;
  transactions?: CustomerTransactions;
  verify(token: string): Promise<CustomerActor | null>;
  ordering: {
    search(query: string): Promise<AssistedStore[]>;
    menu(storeId: string): Promise<AssistedMenu>;
    prepare(actor: IndividualActor, input: PrepareAssistedCart): Promise<AssistedCartReceipt>;
  };
}

const failure = (code: string, message: string, challenge?: string) => ({
  isError: true as const, structuredContent: { code, message }, content: [{ type: "text" as const, text: message }],
  ...(challenge ? { _meta: { "mcp/www_authenticate": [challenge] } } : {})
});

export function makeCustomerMcpServer(options: CustomerMcpOptions, actor: CustomerActor | null) {
  const server = new McpServer({ name: "pizzaos-customer", version: "1.0.0" });
  const metadata = new URL(customerMcpMetadataPath, options.resource);


  function register<S extends z.ZodObject, O extends z.ZodObject>(name: CustomerMcpToolName, inputSchema: S, outputSchema: O,
    action: (input: z.output<S>) => Promise<z.input<O>>) {
    const tool = CUSTOMER_MCP_TOOLS[name];
    const scope = tool.permission === "muse" ? tool.scope : customerMcpScope;
    const challenge = `Bearer resource_metadata="${metadata.href}", scope="${scope}"`;
    const sensitive = tool.permission === "muse" && tool.sensitive;
    const securitySchemes = tool.permission === "public" ? [{ type: "noauth" }]
      : [{ type: "oauth2", scopes: [scope] }];
    server.registerTool(name, {
      description: tool.description, inputSchema: inputSchema as z.ZodObject, outputSchema: outputSchema as z.ZodObject,
      annotations: { readOnlyHint: !tool.mutates, destructiveHint: sensitive, idempotentHint: true, openWorldHint: sensitive || name === "search_delivery_addresses" },
      _meta: { securitySchemes, ...(sensitive && { sensitive: true }) },
    }, async input => {
      if (tool.permission !== "public" && !actor) return failure("unauthorized", "Collega il tuo account PizzaOS.", challenge);
      if (tool.permission === "muse" && !actor?.museScopes?.includes(scope)) {
        return failure("forbidden", "Operazione non autorizzata.");
      }
      if (tool.permission === "customer" && actor?.museScopes && (!options.transactions || !actor.museScopes.includes(customerMcpScope))) {
        return failure("forbidden", "Il collegamento non consente di preparare carrelli.");
      }
      try {
        const output = outputSchema.parse(await action(input as z.output<S>));
        return { structuredContent: output, content: [{ type: "text", text: JSON.stringify(output) }] };
      } catch (error) {
        return error instanceof OrderingError ? failure(error.code, error.message)
          : failure("service_unavailable", sensitive ? "Esito incerto. Verifica lo stato prima di riprovare." : "Servizio temporaneamente non disponibile. Riprova.");
      }
    });
  }

  register("search_stores", z.strictObject({ query: z.string().max(200).default("") }),
    z.strictObject({ stores: z.array(store) }), async ({ query }) => ({ stores: await options.ordering.search(query) }));
  register("get_menu", z.strictObject({ storeId: id }), z.strictObject({
    store, products: z.array(z.object({ id, name: z.string(), priceCents: z.int() }).passthrough()),
    slots: z.array(z.strictObject({ id, service:z.enum(["pickup","delivery"]).optional(), startsAt: z.string(), endsAt: z.string().optional(), timeZone: z.string().optional() })),
    deliveryAvailable: z.boolean(), allergenNotice: z.string().optional(),
  }), ({ storeId }) => options.ordering.menu(storeId));
  register("prepare_cart", prepare, receipt, input => {
    if (!actor) throw new OrderingError("unauthorized", "Collega il tuo account PizzaOS.");
    return options.ordering.prepare(actor, input);
  });
  const actions = options.transactions;
  if (actions && (!actor || actor.museScopes)) {
    const add = <S extends z.ZodObject, O extends z.ZodObject>(name: keyof CustomerTransactions, tool: { input: S; output: O },
      action: (actor: IndividualActor, input: z.output<S>) => Promise<z.input<O>>) => {
      register(name, tool.input, tool.output, input => {
        if (!actor) throw new OrderingError("unauthorized", "Collega il tuo account PizzaOS.");
        return action(actor, input);
      });
    };
    add("get_cart", transactions.get_cart, actions.get_cart);
    add("search_delivery_addresses", transactions.search_delivery_addresses, actions.search_delivery_addresses);
    add("quote_order", transactions.quote_order, actions.quote_order);
    add("confirm_order", transactions.confirm_order, actions.confirm_order);
    add("get_checkout_status", transactions.get_checkout_status, actions.get_checkout_status);
    add("list_orders", transactions.list_orders, actions.list_orders);
    add("get_order", transactions.get_order, actions.get_order);
    add("cancel_order", transactions.cancel_order, actions.cancel_order);
    add("quote_order_additions", transactions.quote_order_additions, actions.quote_order_additions);
    add("add_order_items", transactions.add_order_items, actions.add_order_items);
  }
  return server;
}

export function registerCustomerMcp(app: FastifyInstance, options: CustomerMcpOptions): void {
  const resource = new URL(options.resource);
  app.get(customerMcpMetadataPath, async (_request, reply) => reply.header("cache-control", "no-store").send({
    resource: resource.href, authorization_servers: [options.issuer], scopes_supported: options.transactions ? customerScopes : [customerMcpScope],
    bearer_methods_supported: ["header"], resource_name: "PizzaOS",
  }));
  app.route({
    method: ["POST", "GET", "DELETE"], url: resource.pathname, bodyLimit: 64 * 1024,
    async handler(request, reply) {
      reply.header("cache-control", "no-store");
      if (request.headers.origin && request.headers.origin !== resource.origin && request.headers.origin !== options.issuer) {
        return reply.code(403).send({ code: "forbidden", message: "Origine MCP non consentita." });
      }
      const token = request.headers.authorization?.match(/^Bearer ([^\s,]+)$/i)?.[1];
      const actor = token ? await options.verify(token) : null;
      const headers = new Headers();
      for (const key of ["accept", "content-type", "mcp-protocol-version", "mcp-session-id"]) {
        const value = request.headers[key];
        if (typeof value === "string") headers.set(key, value);
      }
      const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      const server = makeCustomerMcpServer(options, actor);
      try {
        await server.connect(transport);
        const response = await transport.handleRequest(new Request(resource, { method: request.method, headers }), { parsedBody: request.body });
        response.headers.forEach((value, name) => reply.header(name, value));
        return reply.code(response.status).send(response.body ? Buffer.from(await response.arrayBuffer()) : undefined);
      } finally {
        await server.close();
      }
    },
  });
}
