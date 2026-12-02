import type { Pool, PoolClient } from 'pg';

export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };
export type JsonDocument = { [key: string]: JsonValue };
export interface EntityRef { namespace: string; id: string; }
export type EntityResource = EntityRef | { ref: EntityRef; mode: 'shared' | 'exclusive' };
export interface EntityDimensions { storeId?: string; customerId?: string; orderId?: string; groupId?: string; }
export interface EntityRecord { ref: EntityRef; version: number; document: JsonDocument; dimensions: EntityDimensions; }
export interface EntityQuery extends EntityDimensions { namespace: string; limit?: number; afterId?: string; }
export interface EntityReader {
  get(ref: EntityRef): Promise<EntityRecord | null>;
  query(query: EntityQuery): Promise<EntityRecord[]>;
}
export interface EntityWriter extends EntityReader {
  put(ref: EntityRef, document: JsonDocument, dimensions?: EntityDimensions): Promise<EntityRecord>;
  remove(ref: EntityRef): Promise<void>;
}
export interface EntityChange { ref: EntityRef; before: EntityRecord | null; after: EntityRecord | null; }
export interface EntityRepositoryOptions {
  timeoutMs?: number;
  beforeCommit?(connection: PoolClient, changes: readonly EntityChange[]): Promise<void>;
  observePhase?(phase: 'poolAcquire' | 'begin' | 'resources' | 'callback' | 'beforeCommit' | 'commit' | 'total', elapsedMs: number): void;
}
export interface EntityRepository {
  read<T>(work: (reader: EntityReader) => T | Promise<T>): Promise<T>;
  write<T>(resources: readonly EntityResource[], work: (writer: EntityWriter) => T | Promise<T>): Promise<T>;
}
export declare const entitySchemaSql: string;
export declare function canonicalEntityDocument(value: unknown): string;
export declare function createEntityRepository(pool: Pool, options?: EntityRepositoryOptions): EntityRepository;
