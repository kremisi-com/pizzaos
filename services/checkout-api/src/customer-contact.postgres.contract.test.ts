// @vitest-environment node
// Repository contract only: no assumptions about SQL table layout.
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { Pool } from "pg";
import { createPostgresCustomerContacts } from "./customer-contact";

const database = process.env.PIZZAOS_TEST_DATABASE_URL;
const safeDatabase = database && new URL(database).pathname === "/pizzaos_individual_test";

describe.skipIf(!safeDatabase)("contatti cliente: persistenza PostgreSQL indipendente", () => {
  it("il nuovo repository legge i salvataggi del precedente e isola gli account", async () => {
    const schema = `contact_test_${randomUUID().replaceAll("-", "")}`;
    const admin = new Pool({ connectionString: database, max: 1 });
    const first = new Pool({ connectionString: database, max: 1, options: `-c search_path=${schema}` });
    const second = new Pool({ connectionString: database, max: 1, options: `-c search_path=${schema}` });
    try {
      await admin.query(`CREATE SCHEMA "${schema}"`);
      await first.query(await readFile(new URL("./schema.sql", import.meta.url), "utf8"));
      const original = createPostgresCustomerContacts(first);
      expect(await original.get("alice")).toBeNull();
      expect(await original.save("alice", { phone: "3331111111" })).toEqual({ phone: "3331111111" });
      const restarted = createPostgresCustomerContacts(second);
      expect(await restarted.get("alice")).toEqual({ phone: "3331111111" });
      expect(await restarted.get("bob")).toBeNull();
      await restarted.save("bob", { phone: "3332222222" });
      await restarted.save("alice", { phone: "3339999999" });
      expect(await original.get("alice")).toEqual({ phone: "3339999999" });
      expect(await original.get("bob")).toEqual({ phone: "3332222222" });
    } finally {
      await first.end();
      await second.end();
      await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await admin.end();
    }
  });
});
