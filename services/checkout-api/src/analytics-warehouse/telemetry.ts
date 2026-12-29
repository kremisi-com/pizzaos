import {
  menuTelemetryEventLimit, menuTelemetryLayout, menuTelemetryLayoutRevision,
  type MenuTelemetryCell, type PilotAnalyticsMenuTelemetry,
} from "@pizzaos/domain";
import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import { z } from "zod";
import type { OrderingService } from "../ordering-contract";
import { OrderingError } from "../ordering-error";
import { orderingSubdomainForOrigin } from "../ordering-sites";

const id = z.string().min(1).max(200).refine(value => value.trim() === value && !value.includes("\0"));
const localDateSchema = z.iso.date();
const cell = z.strictObject({ sectionId: id, productId: id, position: z.int().nonnegative() });
const batch = z.strictObject({
  menuId: id,
  layoutRevision: z.string().regex(/^[a-f0-9]{64}$/),
  events: z.array(cell.extend({ kind: z.enum(["impression", "click"]) })).min(1).max(menuTelemetryEventLimit),
});
const telemetryRange = z.strictObject({ storeId: id, fromDate: localDateSchema, throughDate: localDateSchema })
  .refine(({ fromDate, throughDate }) => {
    const difference = Date.parse(throughDate) - Date.parse(fromDate);
    return difference >= 0 && difference < 31 * 86_400_000;
  });
const cellLimit = 500;

type QueryPool = Pick<Pool, "query">;

export interface MenuTelemetryOptions {
  service: Pick<OrderingService, "menuTelemetryCatalog">;
  source: QueryPool;
  pool: QueryPool;
  customerOrigin?: string;
  pilotCustomerOrigin?: string;
  orderingDomain?: string;
  now?: () => Date;
}

function readEpoch(source: QueryPool, storeId: string) {
  return source.query<{ epoch: string }>(`SELECT epoch FROM warehouse_source_state
    WHERE id=1 AND bootstrapped_at IS NOT NULL AND (store_ids IS NULL OR $1=ANY(store_ids))`, [storeId])
    .then(({ rows }) => rows[0]?.epoch ?? null);
}

function localDate(instant: Date, timeZone: string) {
  const format = new Intl.DateTimeFormat("sv-SE", { timeZone, calendar: "gregory", numberingSystem: "latn", dateStyle: "short" });
  return format.format(instant);
}

function cellKey({ sectionId, productId, position }: MenuTelemetryCell) {
  return JSON.stringify([sectionId, productId, position]);
}

export function registerWarehouseMenuTelemetry(app: FastifyInstance, options: MenuTelemetryOptions) {
  app.post<{ Params: { id: string } }>("/v1/pilot/stores/:id/menu-telemetry", { bodyLimit: 16 * 1024 }, async (request, reply) => {
    const origin = request.headers["x-pizzaos-origin"];
    if (typeof origin !== "string" || request.headers.origin !== origin || request.headers.cookie || request.headers.authorization) {
      throw new OrderingError("forbidden", "Origine della rilevazione non consentita.");
    }
    const subdomain = orderingSubdomainForOrigin(origin, options.orderingDomain);
    const client = origin === options.customerOrigin || origin === options.pilotCustomerOrigin;
    if (!client && !subdomain) throw new OrderingError("forbidden", "Origine della rilevazione non consentita.");
    const parsed = batch.safeParse(request.body);
    const storeId = id.safeParse(request.params.id);
    if (!parsed.success || !storeId.success) throw new OrderingError("invalid_input", "Eventi del menu non validi.");
    const epoch = await readEpoch(options.source,storeId.data);
    if (!epoch || !options.service.menuTelemetryCatalog) return reply.code(204).send();
    const store = await options.service.menuTelemetryCatalog(storeId.data);
    if (store.id !== storeId.data || (subdomain && !client && subdomain !== store.orderingSubdomain)) {
      throw new OrderingError("not_found", "Percorso non disponibile per questa sede.");
    }
    const layout = menuTelemetryLayout(store);
    const { menuId, layoutRevision, events } = parsed.data;
    if (!layout || layout.menuId !== menuId || await menuTelemetryLayoutRevision(layout.key) !== layoutRevision) {
      return reply.code(204).send();
    }
    const known = new Set(layout.cells.map(cellKey));
    if (events.some(event => !known.has(cellKey(event)))) throw new OrderingError("invalid_input", "Posizione del menu non valida.");
    const day = localDate((options.now ?? (() => new Date()))(), store.timeZone ?? "Europe/Rome");

    // Group repeated cells and lock them in stable order within the single bounded warehouse write.
    await options.pool.query(`
      INSERT INTO warehouse_menu_interactions_daily AS current
        (epoch,store_id,local_date,menu_id,layout_revision,section_id,position_index,product_id,impressions,clicks)
      SELECT active.epoch,$2,$3::date,$4,$5,event."sectionId",event.position,event."productId",
        count(*) FILTER (WHERE event.kind='impression'),count(*) FILTER (WHERE event.kind='click')
      FROM warehouse_menu_telemetry_epoch active
      CROSS JOIN jsonb_to_recordset($6::jsonb) AS event(kind text,"sectionId" text,position integer,"productId" text)
      WHERE active.epoch=$1::uuid
      GROUP BY active.epoch,event."sectionId",event.position,event."productId"
      ORDER BY event."sectionId",event.position,event."productId"
      ON CONFLICT(epoch,store_id,local_date,menu_id,layout_revision,section_id,position_index,product_id)
      DO UPDATE SET impressions=current.impressions+EXCLUDED.impressions,clicks=current.clicks+EXCLUDED.clicks`,
    [epoch, store.id, day, menuId, layoutRevision, JSON.stringify(events)]);
    return reply.code(204).send();
  });
}

export async function readWarehouseMenuTelemetry(warehouse: QueryPool, source: QueryPool, query: z.output<typeof telemetryRange>): Promise<PilotAnalyticsMenuTelemetry | null> {
  const range = telemetryRange.safeParse(query);
  if (!range.success) throw new OrderingError("invalid_input", "Intervallo delle interazioni del menu non valido.");
  const { storeId, fromDate, throughDate } = range.data;
  const epoch = await readEpoch(source,storeId);
  if (!epoch) return null;
  type Row = {
    menu_id: string; layout_revision: string; section_id: string; position_index: number;
    product_id: string; impressions: string; clicks: string;
  };
  const { rows } = await warehouse.query<Row | {menu_id: null}>(`
    SELECT data.* FROM warehouse_menu_telemetry_epoch active
    LEFT JOIN LATERAL (
      SELECT menu_id, layout_revision, section_id, position_index, product_id,
        sum(impressions)::text AS impressions, sum(clicks)::text AS clicks
      FROM warehouse_menu_interactions_daily
      WHERE epoch=active.epoch AND store_id=$2 AND local_date BETWEEN $3::date AND $4::date
      GROUP BY menu_id,layout_revision,section_id,position_index,product_id
      ORDER BY menu_id,layout_revision,section_id,position_index,product_id
      LIMIT $5
    ) data ON true
    WHERE active.epoch=$1::uuid
    ORDER BY menu_id,layout_revision,section_id,position_index,product_id`,
  [epoch, storeId, fromDate, throughDate, cellLimit + 1]);
  const cells = rows.filter((row): row is Row => row.menu_id !== null).slice(0, cellLimit).map(row => ({
    menuId: row.menu_id, layoutRevision: row.layout_revision, sectionId: row.section_id, position: row.position_index,
    productId: row.product_id, impressions: Number(row.impressions), clicks: Number(row.clicks),
  }));
  return rows.length ? { ...range.data, cells, truncated: rows.length > cellLimit } : null;
}
