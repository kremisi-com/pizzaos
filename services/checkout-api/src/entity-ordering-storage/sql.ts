import type { PoolClient, QueryResult, QueryResultRow } from "pg";
import type { OrderingRepositoryHooks } from "../postgres-repository";
import { observeDuration } from "./diagnostics";
/** The domain adapter needs only this typed, parameterized SQL boundary. */
export interface OrderingSql {
  query<Row extends QueryResultRow = Record<string, unknown>>(statement: string, values?: unknown[]): Promise<QueryResult<Row>>;
}
export function timedOrderingSql(connection: PoolClient, hooks: OrderingRepositoryHooks): OrderingSql {
  return {
    async query<Row extends QueryResultRow = Record<string, unknown>>(statement: string, values?: unknown[]): Promise<QueryResult<Row>> {
      const phase = /ordering_entity_resources/.test(statement) ? "entityLockSql"
        : /^\s*SELECT\b/i.test(statement) ? "entityReadSqlAndDecode" : "entityWriteSqlAndDecode";
      const started = performance.now();
      try { return await connection.query<Row>(statement, values); }
      finally { observeDuration(hooks, phase, performance.now() - started); }
    }
  };
}
