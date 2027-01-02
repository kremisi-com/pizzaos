import { timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createExecutionRuntime } from "../execution-runtime";
import { restaurantStripeConfiguration } from "./configuration";
import { createRestaurantBilling } from "./billing";
import { runProposalSchedule } from "./proposal-schedule";

export default async function proposalsCron(request: IncomingMessage, response: ServerResponse) {
  response.setHeader("cache-control", "no-store");
  const secret = process.env.CRON_SECRET;
  const actual = Buffer.from(request.headers.authorization ?? "");
  const expected = Buffer.from("Bearer " + secret);
  if (!secret || request.method !== "GET" || actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    response.writeHead(401).end();
    return;
  }
  const runtime = await createExecutionRuntime();
  try {
    const { config, pool, stripe, integrations, email } = runtime;
    if (!stripe) { response.writeHead(503).end(); return; }
    const { adminOrigin, stripeConfiguration } = restaurantStripeConfiguration(process.env, config);
    const billing = createRestaurantBilling(pool, stripe, stripeConfiguration, integrations);
    await runProposalSchedule({
      pool,
      email,
      adminOrigin,
      superadminEmails: config.superadminEmails,
      checkout: billing.checkout,
      superadmin: () => {
        throw new Error("Operazione non disponibile.");
      }
    });
    response.writeHead(204).end();
  } catch {
    response.writeHead(503).end();
  } finally {
    await runtime.close();
  }
}
