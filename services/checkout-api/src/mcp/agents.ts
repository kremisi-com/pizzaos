import { createHash } from "node:crypto";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import { z } from "zod";
import { authorized, claim, finish, outcome } from "../restaurant-onboarding/agent-runs";
import { AGENT_TOOLS } from "./agents-registry";

export const agentPath = "/mcp/agents";

export function registerAgentMcp(app: FastifyInstance, pool: Pool, emails: string[], origin: string) {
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
