import type { Pool } from "pg";
import { processPrivacy } from "./privacy";
import { accounts, notify, type Options } from "./accounts";
import { expireCoordinates } from "./coordinates";
import { expireGroups } from "./records";
import { expireOrders } from "./orders";
import { expireCoupons, expireLogs } from "./logs";

export async function maintain(pool: Pool, options: Options) {
  const { apply } = options;
  const db = await pool.connect();
  const result = await (async () => {
    try {
      await db.query(apply ? "BEGIN" : "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      await db.query("SET LOCAL TIME ZONE 'UTC'");
      await db.query("SET LOCAL lock_timeout='3s'");
      await db.query("SET LOCAL statement_timeout='15s'");
      const control = await db.query(`SELECT rollback_open FROM ordering_storage_control
        WHERE id=1 AND mode='entities' AND NOT writes_paused ${apply ? "FOR UPDATE" : ""}`);
      if (!control.rowCount) throw new Error("Storage unavailable");
      if (apply) await db.query("LOCK TABLE customer_retention,order_note_holds IN SHARE ROW EXCLUSIVE MODE");
      if (apply && !options.request) {
        await db.query(`INSERT INTO ordering_entity_retention_clock(kind,id,stamp)
          SELECT 'group',group_id,document#>>'{value,revision}' FROM ordering_entity_records
            WHERE namespace='ordering-groups' AND group_id IS NOT NULL AND document#>>'{value,revision}' IS NOT NULL
          UNION ALL SELECT 'payment',id,'legacy' FROM ordering_entity_order_index WHERE status IN ('completed','cancelled')
          UNION ALL SELECT 'shares',group_id,'legacy' FROM ordering_entity_records WHERE namespace='ordering-group-payment' AND group_id IS NOT NULL
          UNION ALL SELECT 'push',id,status FROM ordering_entity_push_index WHERE status IN ('sent','skipped')
          ON CONFLICT DO NOTHING`);
      }
      const stats = options.request ? {} : { ...await expireLogs(db, apply), groups: await expireGroups(db, apply),
        coordinates: await expireCoordinates(db, apply), coupons: await expireCoupons(db, apply), ...await expireOrders(db, apply) };
      const privacy = apply && !options.request ? await processPrivacy(db, options.superadmins) : 0;
      const { counts, notices } = await accounts(db, options);
      if (apply && control.rows[0].rollback_open && (privacy || counts.accounts || Object.values(stats).some(Boolean))) {
        await db.query("INSERT INTO ordering_entity_write_receipts DEFAULT VALUES");
      }
      await db.query("COMMIT");
      return { stats, counts, notices };
    } catch (error) {
      await db.query("ROLLBACK");
      throw error;
    } finally { db.release(); }
  })();
  const confirmed = await notify(pool, result.notices, options.mail);
  return { apply, ...result.stats, ...result.counts, confirmed };
}
