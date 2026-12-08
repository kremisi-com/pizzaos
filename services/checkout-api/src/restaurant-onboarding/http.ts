import type { FastifyInstance, FastifyRequest } from "fastify";
import type { IndividualActor, RestaurantPlatformOverview, RestaurantRegistrationInput, RestaurantRegistrationView, RestaurantStoreOverview } from "@pizzaos/domain";
import { OrderingError } from "../ordering-service";

export interface RestaurantOnboardingPort {
  registration(actor: IndividualActor): Promise<RestaurantRegistrationView>;
  saveRegistration(actor: IndividualActor, input: RestaurantRegistrationInput): Promise<RestaurantRegistrationView>;
  checkout(actor: IndividualActor): Promise<{ url: string }>;
  existingGrowCheckout(actor: IndividualActor, storeId: string): Promise<{ url: string }>;
  platform(actor: IndividualActor, range: { from?: string; to?: string }): Promise<RestaurantPlatformOverview>;
  store(actor: IndividualActor, storeId: string): Promise<RestaurantStoreOverview>;
  connect(actor: IndividualActor, storeId: string, mode: "new" | "existing"): Promise<{ url: string }>;
  portal(actor: IndividualActor, storeId: string): Promise<{ url: string }>;
  renewal(actor: IndividualActor, storeId: string, input: { expected: boolean; enabled: boolean }): Promise<RestaurantStoreOverview>;
  publish(actor: IndividualActor, storeId: string, subdomain: string): Promise<RestaurantStoreOverview>;
}

const prefix = "/v1/pilot/restaurant-onboarding";
const textField = (maxLength: number) => ({ type: "string", minLength: 1, maxLength });
const registrationFields = { firstName: textField(100), lastName: textField(100), phone: textField(32), restaurantName: textField(150), address: textField(250) };
const strict = (properties: Record<string, object>) => ({ type: "object", properties, additionalProperties: false });
const body = (properties: Record<string, object>) => ({ body: { ...strict(properties), required: Object.keys(properties) } });

function exactBody(keys: string[], fieldType: "string" | "boolean" = "string") {
  return async (request: FastifyRequest) => {
    const value = request.body;
    if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== keys.length
      || keys.some(key => !Object.hasOwn(value, key) || typeof (value as Record<string, unknown>)[key] !== fieldType)) {
      throw new OrderingError("invalid_input", "Dati della richiesta non validi.");
    }
  };
}

export function registerRestaurantOnboardingRoutes(app: FastifyInstance, options: {
  authenticate(request: FastifyRequest): Promise<IndividualActor | null>;
  onboarding: RestaurantOnboardingPort;
  callback?(actor: IndividualActor, state: string, code?: string): Promise<string>;
  adminOrigin?: string;
}): void {
  const { onboarding } = options;
  app.register(async routes => {
    routes.addHook("onRequest", async (request, reply) => {
      reply.header("cache-control", "no-store");
      if (options.adminOrigin && request.headers["x-pizzaos-origin"] !== options.adminOrigin) {
        throw new OrderingError("forbidden", "Funzione disponibile nell’area amministrativa.");
      }
    });
    async function actor(request: FastifyRequest) {
      const current = await options.authenticate(request);
      if (!current) throw new OrderingError("unauthorized", "Accedi per continuare.");
      return current;
    }
    routes.get("/registration", async request => onboarding.registration(await actor(request)));
    routes.put<{ Body: RestaurantRegistrationInput }>("/registration", { schema: body(registrationFields), preValidation: exactBody(Object.keys(registrationFields)) },
      async request => onboarding.saveRegistration(await actor(request), request.body));
    routes.post("/registration/checkout", async request => onboarding.checkout(await actor(request)));
    routes.post<{ Params: { id: string } }>("/stores/:id/grow/checkout",
      async request => onboarding.existingGrowCheckout(await actor(request), request.params.id));
    routes.get<{ Querystring: { from?: string; to?: string } }>("/platform", { schema: { querystring: strict({ from: textField(10), to: textField(10) }) } },
      async request => onboarding.platform(await actor(request), request.query));
    routes.get<{ Params: { id: string } }>("/stores/:id", async request => onboarding.store(await actor(request), request.params.id));
    routes.post<{ Params: { id: string }; Body: { mode: "new" | "existing" } }>("/stores/:id/connect",
      { schema: body({ mode: { type: "string", enum: ["new", "existing"] } }), preValidation: exactBody(["mode"]) },
      async request => onboarding.connect(await actor(request), request.params.id, request.body.mode));
    routes.post<{ Params: { id: string } }>("/stores/:id/portal", async request => onboarding.portal(await actor(request), request.params.id));
    routes.post<{ Params: { id: string }; Body: { expected: boolean; enabled: boolean } }>("/stores/:id/renewal",
      { schema: body({ expected: { type: "boolean" }, enabled: { type: "boolean" } }), preValidation: exactBody(["expected", "enabled"], "boolean") },
      async request => onboarding.renewal(await actor(request), request.params.id, request.body));
    routes.post<{ Params: { id: string }; Body: { subdomain: string } }>("/stores/:id/publish",
      { schema: body({ subdomain: textField(63) }), preValidation: exactBody(["subdomain"]) },
      async request => onboarding.publish(await actor(request), request.params.id, request.body.subdomain));
    const completeConnect = options.callback;
    if (completeConnect) routes.get<{ Querystring: { state?: string; code?: string } }>("/connect/callback", async (request, reply) => {
      const current = await options.authenticate(request);
      if (!current) return reply.redirect("/accesso?area=registrazione");
      const { state, code } = request.query;
      if (typeof state !== "string") return reply.redirect("/operazioni/integrazioni?stripe=interrotto");
      return reply.redirect(await completeConnect(current, state, typeof code === "string" ? code : undefined));
    });
  }, { prefix });
}
