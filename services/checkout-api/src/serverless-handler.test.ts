import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import Fastify from "fastify";
import { expect, it, vi } from "vitest";
import { createServerlessHandler } from "./serverless-handler";

it("isolates entry points and retries a failed startup only on a subsequent request", async () => {
  const app = Fastify();
  const start = vi.fn(async () => app).mockRejectedValueOnce(new Error("startup"));
  const handler = createServerlessHandler(start);
  const request = new IncomingMessage(new Socket());
  const failed = new ServerResponse(request);
  const writeHead = vi.spyOn(failed, "writeHead");
  await handler(request, failed);
  expect(failed.statusCode).toBe(503);
  expect(writeHead).toHaveBeenCalledWith(503, { "cache-control": "no-store" });
  app.server.removeAllListeners("request");
  app.server.on("request", (_request, response) => response.emit("finish"));
  const success = new ServerResponse(request);
  await Promise.all([handler(request, success), handler(request, new ServerResponse(request))]);
  expect(start).toHaveBeenCalledTimes(2);
  expect(success.listenerCount("close")).toBe(0);
  await createServerlessHandler(start)(request, new ServerResponse(request));
  expect(start).toHaveBeenCalledTimes(3);
  await app.close();
  request.socket.destroy();
});
