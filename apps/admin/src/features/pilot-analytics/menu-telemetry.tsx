import type { IndividualStore, PilotAnalyticsMenuTelemetry, PilotAnalyticsMenuTelemetryCell, PilotAnalyticsOverview } from "@pizzaos/domain";
import type { CSSProperties } from "react";
import styles from "./pilot-analytics.module.css";

export type AnalyticsCatalog = Pick<IndividualStore, "id" | "menu" | "products">;

const count = new Intl.NumberFormat("it-IT");
const percentage = new Intl.NumberFormat("it-IT", { style: "percent", maximumFractionDigits: 1 });

function heat(amount: number): CSSProperties {
  return { "--analytics-heat": `${Math.min(amount, 1) * 28}%` } as CSSProperties;
}

function layouts(telemetry: PilotAnalyticsMenuTelemetry) {
  const versions = new Map<string, PilotAnalyticsMenuTelemetryCell[]>();
  for (const cell of telemetry.cells) {
    const key = JSON.stringify([cell.menuId, cell.layoutRevision]);
    const existing = versions.get(key) ?? [];
    existing.push(cell);
    versions.set(key, existing);
  }
  return versions;
}

export function AnalyticsMenuTelemetry({ warehouse, storeId, catalog }: {
  warehouse: PilotAnalyticsOverview;
  storeId: string;
  catalog?: AnalyticsCatalog | null;
}) {
  const telemetry = warehouse.menuTelemetry;
  if (warehouse.scope !== "store" || !telemetry || telemetry.storeId !== storeId) return null;
  const scopedCatalog = catalog?.id === storeId ? catalog : undefined;
  const menu = scopedCatalog?.menu;
  const sectionNames = new Map(menu?.sections.map(section => [section.id, section.name]));
  const productNames = new Map(warehouse.products.filter(product => product.storeId === storeId)
    .map(product => [product.productId, product.name]));
  for (const product of scopedCatalog?.products ?? []) productNames.set(product.id, product.name);
  const versions = layouts(telemetry);
  const maxImpressions = telemetry.cells.reduce((highest, cell) => Math.max(highest, cell.impressions), 0);

  return <section className={styles.dataSection}>
    <h3>Interazioni nel menu</h3>
    <p className={styles.period}>{telemetry.fromDate} — {telemetry.throughDate}</p>
    {telemetry.truncated && <p>Elenco parziale delle posizioni registrate nel periodo.</p>}
    {versions.size === 0 ? <p>Nessuna interazione registrata nel periodo.</p> : <>
      <p className={styles.period}>L’intensità del colore indica più impressioni o un rapporto più alto di clic su impressioni.</p>
      <div className={styles.tableWrap} tabIndex={0} role="region" aria-label="Scorri le interazioni nel menu">
        <table className={`${styles.table} ${styles.menuTable}`} aria-label="Interazioni nel menu">
          <thead><tr><th scope="col">Sezione</th><th scope="col">Posizione</th><th scope="col">Prodotto</th>
            <th scope="col">Impressioni</th><th scope="col">Clic</th><th scope="col">Clic su impressioni</th></tr></thead>
          {[...versions].map(([key, cells]) => {
            const { menuId, layoutRevision } = cells[0];
            const namedMenu = menu?.id === menuId ? menu : undefined;
            return <tbody key={key}>
              <tr className={styles.menuGroup}><th scope="rowgroup" colSpan={6}>
                {namedMenu?.name ?? menuId} · Revisione <abbr title={layoutRevision}>{layoutRevision.slice(0, 12)}</abbr>
              </th></tr>
              {cells.sort((left, right) => left.sectionId.localeCompare(right.sectionId) || left.position - right.position
                || left.productId.localeCompare(right.productId)).map(cell => {
                const ratio = cell.impressions > 0 ? cell.clicks / cell.impressions : null;
                return <tr key={JSON.stringify([cell.sectionId, cell.position, cell.productId])}>
                  <td>{(namedMenu && sectionNames.get(cell.sectionId)) || cell.sectionId}</td>
                  <td>{count.format(cell.position + 1)}</td>
                  <th scope="row">{productNames.get(cell.productId) ?? cell.productId}</th>
                  <td className={styles.menuHeat} style={heat(maxImpressions ? cell.impressions / maxImpressions : 0)}>{count.format(cell.impressions)}</td>
                  <td>{count.format(cell.clicks)}</td>
                  <td className={styles.menuHeat} style={heat(ratio ?? 0)}
                    aria-label={ratio === null ? "Nessuna impressione registrata" : undefined}>
                    {ratio === null ? "—" : percentage.format(ratio)}
                  </td>
                </tr>;
              })}
            </tbody>;
          })}
        </table>
      </div>
    </>}
  </section>;
}
