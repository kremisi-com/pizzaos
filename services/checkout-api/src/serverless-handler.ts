import type { IncomingMessage, ServerResponse } from "node:http";
import type { FastifyInstance } from "fastify";

/** Each entry point owns its lazy runtime. A failed initialization can be retried. */
export function createServerlessHandler(start: () => Promise<FastifyInstance>) {
  let runtime: ReturnType<typeof start> | undefined;
  return async function handler(request: IncomingMessage, response: ServerResponse) {
    try {
      runtime ??= start().catch(error => { runtime = undefined; throw error; });
      const app = await runtime;
      if (response.destroyed || response.writableFinished) return;
      await new Promise<void>(resolve => {
        const done = () => { response.off("finish", done); response.off("close", done); resolve(); };
        response.once("finish", done);
        response.once("close", done);
        app.server.emit("request", request, response);
      });
    } catch {
      if (!response.headersSent) response.writeHead(503, { "cache-control": "no-store" });
      response.end();
    }
  };
}
