// @vitest-environment node
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createPostgresOrderingRepository } from "./postgres-repository";

const schema = `postgres_read_contract_${randomUUID().replaceAll("-", "")}`;
let databaseUrl: string;
let admin: Pool;
let pool: Pool;
let writerPool: Pool;
let repository: ReturnType<typeof createPostgresOrderingRepository>;
let writer: ReturnType<typeof createPostgresOrderingRepository>;
const beforeCommit = vi.fn(async () => undefined);

function requireRead(repo = repository) {
  if (!repo.read) throw new Error("The PostgreSQL repository must implement read");
  return repo.read.bind(repo);
}

beforeAll(async () => {
  const configured = process.env.PIZZAOS_TEST_DATABASE_URL;
  if (!configured || new URL(configured).pathname !== "/pizzaos_individual_test") {
    throw new Error("PIZZAOS_TEST_DATABASE_URL must target pizzaos_individual_test");
  }
  databaseUrl = configured;
  admin = new Pool({ connectionString: databaseUrl });
  await admin.query(`CREATE SCHEMA ${schema}`);
  pool = new Pool({ connectionString: databaseUrl, options: `-c search_path=${schema},public` });
  writerPool = new Pool({ connectionString: databaseUrl, options: `-c search_path=${schema},public` });
  await pool.query(await readFile(new URL("./schema.sql", import.meta.url), "utf8"));
  repository = createPostgresOrderingRepository(pool, { beforeCommit });
  writer = createPostgresOrderingRepository(writerPool);
});

beforeEach(async () => {
  await repository.transact((state) => { state.cursor = 1; });
  beforeCommit.mockClear();
});

afterAll(async () => {
  await Promise.all([pool?.end(), writerPool?.end()]);
  if (admin) {
    await admin.query(`DROP SCHEMA ${schema} CASCADE`);
    await admin.end();
  }
});

describe("PostgreSQL pure read public contract", () => {
  it("reads committed state without waiting for an uncommitted writer and observes its later commit", async () => {
    let enterWriter: (() => void) | undefined;
    let releaseWriter: (() => void) | undefined;
    const entered = new Promise<void>((resolve) => { enterWriter = resolve; });
    const released = new Promise<void>((resolve) => { releaseWriter = resolve; });
    const writing = writer.transact(async (state) => {
      state.cursor = 2;
      enterWriter?.();
      await released;
    });
    await entered;
    let deadline: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeout = new Promise<never>((_resolve, reject) => {
        deadline = setTimeout(() => reject(new Error("read waited for the uncommitted writer")), 1_000);
      });
      expect(await Promise.race([requireRead()((state) => state.cursor), timeout])).toBe(1);
    } finally {
      if (deadline) clearTimeout(deadline);
      releaseWriter?.();
      await writing;
    }
    expect(await requireRead()((state) => state.cursor)).toBe(2);
    expect(beforeCommit).not.toHaveBeenCalled();
  });

  it("ignores callback mutations and does not invoke write hooks", async () => {
    await requireRead()((state) => { state.cursor = 99; });
    expect(await requireRead()((state) => state.cursor)).toBe(1);
    expect(beforeCommit).not.toHaveBeenCalled();
  });

  it("returns detached values that cannot mutate later reads", async () => {
    const returned = await requireRead()((state) => state);
    returned.cursor = 99;
    expect(await requireRead()((state) => state.cursor)).toBe(1);
    expect(beforeCommit).not.toHaveBeenCalled();
  });

  it("propagates callback failure without persisting its partial mutation", async () => {
    const failure = new Error("contract read callback failure");
    await expect(requireRead()((state) => { state.cursor = 99; throw failure; })).rejects.toBe(failure);
    expect(await requireRead()((state) => state.cursor)).toBe(1);
    expect(beforeCommit).not.toHaveBeenCalled();
  });

  it("refreshes a populated cache after another repository commits", async () => {
    expect(await requireRead()((state) => state.cursor)).toBe(1);
    await writer.transact((state) => { state.cursor = 2; });
    expect(await requireRead()((state) => state.cursor)).toBe(2);
    expect(beforeCommit).not.toHaveBeenCalled();
  });

  it("propagates database unavailability even after a successful cached read", async () => {
    const unavailablePool = new Pool({ connectionString: databaseUrl, options: `-c search_path=${schema},public` });
    const isolated = createPostgresOrderingRepository(unavailablePool);
    try {
      expect(await requireRead(isolated)((state) => state.cursor)).toBe(1);
    } finally {
      await unavailablePool.end();
    }
    await expect(requireRead(isolated)((state) => state.cursor)).rejects.toThrow();
  });
});
