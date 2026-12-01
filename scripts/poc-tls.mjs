import { execFileSync } from "node:child_process";
import { X509Certificate } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const root = fileURLToPath(new URL("../", import.meta.url));
const directory = path.join(root, ".codex/poc-tls");
export const certificatePath = path.join(directory, "localhost.crt");
export const keyPath = path.join(directory, "localhost.key");

/** Local test credentials only: never installed into an operating-system trust store. */
export function ensurePocCertificate() {
  if (existsSync(certificatePath) && existsSync(keyPath)) {
    const certificate = new X509Certificate(readFileSync(certificatePath));
    if (certificate.checkIP("127.0.0.1") && Date.parse(certificate.validTo) > Date.now() + 86_400_000) return;
  }
  let executable = "openssl";
  try { execFileSync(executable, ["version"], { stdio: "pipe", windowsHide: true }); }
  catch (error) {
    if (process.platform !== "win32") throw error;
    const git = execFileSync("where.exe", ["git"], { encoding: "utf8", windowsHide: true }).trim().split(/\r?\n/)[0];
    executable = path.resolve(path.dirname(git), "../usr/bin/openssl.exe");
    if (!existsSync(executable)) throw new Error("OpenSSL richiesto per il certificato HTTPS locale dei test POC.");
  }
  mkdirSync(directory, { recursive: true });
  execFileSync(executable, ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-sha256", "-days", "2",
    "-subj", "/CN=localhost", "-addext", "subjectAltName=IP:127.0.0.1,DNS:localhost",
    "-keyout", keyPath, "-out", certificatePath], { stdio: "pipe", windowsHide: true });
}
