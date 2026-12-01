import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import { createRequire } from "node:module";
import path from "node:path";
import { certificatePath, keyPath, root } from "./poc-tls.mjs";

const applications = { landing: [3010, 13010], client: [3001, 13001], admin: [3002, 13002] };
const name = process.argv[2];
if (!Object.hasOwn(applications, name) || process.env.PIZZAOS_E2E_POC_HTTPS !== "1") {
  throw new Error("Il proxy HTTPS è riservato al default POC locale.");
}
const [publicPort, internalPort] = applications[name];
const directory = path.join(root, "apps", name);
const require = createRequire(import.meta.url);
const next = require.resolve("next/dist/bin/next", { paths: [directory] });
const child = spawn(process.execPath, [next, "start", "--hostname", "127.0.0.1", "--port", String(internalPort)], {
  cwd: directory, env: process.env, stdio: "inherit", shell: false, windowsHide: true,
});
const connections = new Set();
const proxy = https.createServer({ key: readFileSync(keyPath), cert: readFileSync(certificatePath) }, (incoming, outgoing) => {
  const upstream = http.request({ hostname: "127.0.0.1", port: internalPort, path: incoming.url, method: incoming.method,
    headers: { ...incoming.headers, "x-forwarded-host": incoming.headers.host, "x-forwarded-proto": "https" } }, response => {
    outgoing.writeHead(response.statusCode ?? 502, response.headers);
    response.pipe(outgoing);
  });
  upstream.on("error", () => { if (!outgoing.headersSent) outgoing.writeHead(502); outgoing.end("Server locale non ancora disponibile."); });
  incoming.on("aborted", () => upstream.destroy());
  incoming.pipe(upstream);
});
proxy.on("connection", socket => { connections.add(socket); socket.once("close", () => connections.delete(socket)); });
let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  proxy.close();
  for (const socket of connections) socket.destroy();
  child.kill("SIGTERM");
}
child.once("error", error => { process.stderr.write(`${error.message}\n`); stop(1); });
child.once("exit", code => stop(code ?? 1));
proxy.once("error", error => { process.stderr.write(`${error.message}\n`); stop(1); });
for (const signal of ["SIGTERM", "SIGINT"]) process.once(signal, () => stop(0));
proxy.listen(publicPort, "127.0.0.1", () => process.stdout.write(`HTTPS POC ${name}: https://127.0.0.1:${publicPort} → 127.0.0.1:${internalPort}\n`));
