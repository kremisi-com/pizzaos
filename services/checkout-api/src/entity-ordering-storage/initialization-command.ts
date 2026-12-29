import { initializationSql } from "./initialization";

try {
  const sql = initializationSql(process.env.PIZZAOS_RELEASE_TARGET ?? "", process.env.PIZZAOS_VERIFIED_SUPERADMIN_EMAIL ?? "");
  process.stdout.write(sql + "\n");
} catch {
  process.stderr.write("Controllare la destinazione e l’identità verificata del SuperAdmin.\n");
  process.exitCode = 1;
}
