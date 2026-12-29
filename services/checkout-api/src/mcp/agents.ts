import { createHash } from "node:crypto";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { ReleaseTarget } from "@pizzaos/domain";
import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import { z } from "zod";
import { authorized, claim, finish, outcome, roadmap, roadmapInput } from "../restaurant-onboarding/agent-runs";
import { candidate, permits, reportInput, sentryState } from "../restaurant-onboarding/sentry";
import { contactInput, pcPower } from "../restaurant-onboarding/pc-power";
import { execution, executionPermits } from "../restaurant-onboarding/execution";
import { workInput } from "../restaurant-onboarding/execution-policy";
import { AGENT_TOOLS } from "./agents-registry";

export const gatePath = "/v1/pilot/sentry/check";
export const agentPath = "/mcp/agents";
const executionGate = "/v1/pilot/execution/check";
export const agentPublicRoutes = [agentPath, gatePath, executionGate] as const;

export function registerAgentMcp(app: FastifyInstance, pool: Pool, emails: string[], origin: string, pilot = false, releaseTarget?: ReleaseTarget) {
  if (pilot && releaseTarget === "pilot") app.post(executionGate, { bodyLimit: 256 }, async (request, reply) => {
    reply.header("cache-control", "private, no-store");
    const target = candidate.extend({ id: z.string().regex(/^T\d+$/), categories: z.array(z.string().max(20)).max(4).optional() }).safeParse(request.body);
    return reply.code(target.success && !request.headers.origin && await executionPermits(pool, emails, target.data) ? 204 : 403).send();
  });
  if (pilot) app.post(gatePath, { bodyLimit: 256 }, async (request, reply) => {
    reply.header("cache-control", "private, no-store");
    const target = candidate.safeParse(request.body);
    return reply.code(target.success && !request.headers.origin && await permits(pool, target.data, emails) ? 204 : 403).send();
  });
  app.post(agentPath, { bodyLimit: 128 * 1024 }, async (request, reply) => {
    reply.header("cache-control", "private, no-store");
    const key = request.headers.authorization?.match(/^Bearer ([0-9a-f]{64})$/)?.[1];
    if (!key || request.headers.origin) return reply.code(403).send();
    const publisher = { digest: createHash("sha256").update(key).digest("hex"), emails };
    if (!await authorized(pool, publisher)) return reply.code(403).send();
    const server = new McpServer({ name: "pizzaos-coordinator", version: "1.0.0" });
    const attempt = z.uuid();
    const answer = (value: object) => ({ content: [{ type: "text" as const, text: JSON.stringify(value) }] });
    server.registerTool(AGENT_TOOLS[0], { inputSchema: z.strictObject({ attempt }) },
      async input => answer(await claim(pool, publisher, input.attempt)));
    server.registerTool(AGENT_TOOLS[1], { inputSchema: z.strictObject({ attempt, result: outcome }) },
      async input => answer(await finish(pool, publisher, input.attempt, input.result)));
    if (pilot) {
      server.registerTool(AGENT_TOOLS[2], { inputSchema: z.strictObject({}) },
        async () => answer(await sentryState(pool, publisher)));
      server.registerTool(AGENT_TOOLS[3], { inputSchema: reportInput },
        async input => answer(await sentryState(pool, publisher, input)));
      server.registerTool(AGENT_TOOLS[4], { inputSchema: z.strictObject({}) },
        async () => answer(await roadmap(pool, publisher)));
      server.registerTool(AGENT_TOOLS[5], { inputSchema: roadmapInput },
        async input => answer(await roadmap(pool, publisher, input)));
      if (releaseTarget === "pilot") server.registerTool(AGENT_TOOLS[7], {
        inputSchema: z.strictObject({ change: workInput.optional() })
      }, async ({ change }) => {
        const state = await execution(pool, publisher, change);
        const tasks = state.tasks.filter(row => row.current &&
          !(row.current.partial && row.delegation?.kind !== "mixed")).map(row => {
          const { delegation, ...assignment } = row;
          if (!delegation || delegation.kind === "human") return assignment;
          const readOnly = delegation.kind === "mixed" || delegation.readOnly;
          const task = { ...row.task, readOnly };
          if (delegation.kind === "mixed") {
            task.title = "Verifica locale in sola lettura";
            task.criterion = delegation.criterion;
            if (delegation.preparationOnly) task.dependencies = "—";
          }
          return { ...assignment, task };
        });
        return answer({ ...state, tasks });
      });
      if (releaseTarget === "pilot") server.registerTool(AGENT_TOOLS[6], { inputSchema: contactInput },
        async input => answer(await pcPower(pool, publisher, input)));
    }
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    try {
      await server.connect(transport);
      const input = new Request(new URL(agentPath, origin), { method: "POST",
        headers: { accept: "application/json, text/event-stream", "content-type": "application/json" } });
      const response = await transport.handleRequest(input, { parsedBody: request.body });
      response.headers.forEach((value, name) => reply.header(name, value));
      return reply.code(response.status).send(response.body ? Buffer.from(await response.arrayBuffer()) : undefined);
    } finally { await server.close(); }
  });
}
