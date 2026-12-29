import { prepareDatabaseRelease, validateDatabaseTarget } from "./database-schema";

Promise.resolve().then(() => {
  validateDatabaseTarget(process.env.DATABASE_URL ?? "", {
    hostname: process.env.PIZZAOS_EXPECTED_DATABASE_HOST ?? "", database: process.env.PIZZAOS_EXPECTED_DATABASE_NAME ?? ""
  });
  return prepareDatabaseRelease({
    requireEmpty: process.env.PIZZAOS_RELEASE_TARGET === "sandbox" || process.env.PIZZAOS_RELEASE_TARGET === "production",
  migrationUrl: process.env.PIZZAOS_MIGRATION_DATABASE_URL ?? "",
  runtimeUrl: process.env.DATABASE_URL ?? "",
  applicationRole: process.env.PIZZAOS_DATABASE_APPLICATION_ROLE ?? ""
  });
}).then(() => process.stdout.write("Database migrato e verificato con il ruolo runtime.\n")).catch(() => {
  process.stderr.write("Database non pronto: pubblicazione bloccata. Verificare configurazione CI, migrazione e privilegi runtime.\n");
  process.exitCode = 1;
});
