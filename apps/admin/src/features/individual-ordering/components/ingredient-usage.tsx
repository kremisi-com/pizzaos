import type { IndividualStore, MenuAdminApi, MenuWorkspace } from "@pizzaos/domain";
import { useEffect, useState } from "react";
import { inventoryUsage } from "../inventory-filters";
import styles from "./individual-operations.module.css";

export function IngredientUsage({ ingredientId, store, loadWorkspace, productHref }: {
  ingredientId: string;
  store: IndividualStore;
  loadWorkspace?: () => ReturnType<MenuAdminApi["workspace"]>;
  productHref?: (menuId: string, productId: string, published: boolean) => string;
}) {
  const [open, setOpen] = useState(false);
  const [workspace, setWorkspace] = useState<MenuWorkspace | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!loadWorkspace) return;
    let active = true;
    setWorkspace(null);
    setError("");
    void loadWorkspace().then(result => { if (active) setWorkspace(result); }).catch(() => {
      if (active) setError("Impossibile caricare gli utilizzi.");
    });
    return () => { active = false; };
  }, [loadWorkspace, attempt]);

  const menus = workspace ? [{ menu: workspace.published, published: true }, ...workspace.drafts.map(menu => ({ menu, published: false }))]
    : !loadWorkspace && store.menu ? [{ menu: { ...store.menu, products: store.products }, published: true }] : [];
  const rows = menus.flatMap(({ menu, published }) => [...inventoryUsage({ ...store, menu, products: menu.products }).get(ingredientId) ?? []]
    .map(([productId, name]) => ({ menu, published, productId, name })));
  const count = loadWorkspace && !workspace ? (error ? "—" : "…") : new Set(rows.map(row => row.productId)).size;
  const duplicateNames = new Set(menus.filter(({ menu }, index) => menus.some(({ menu: other }, otherIndex) =>
    index !== otherIndex && menu.name === other.name)).map(({ menu }) => menu.name));

  return <details className={styles.ingredientUsage} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Visualizza Utilizzi ( {count} )</summary>
    {open && (error ? <div><p role="alert">{error}</p><button className={styles.usageLink} type="button" onClick={() => setAttempt(value => value + 1)}>Riprova</button></div>
      : loadWorkspace && !workspace ? <p role="status">Caricamento…</p>
      : rows.length ? <div className={styles.usageTableScroll}><table>
        <thead><tr><th scope="col">Menu</th><th scope="col">Prodotto</th></tr></thead>
        <tbody>{rows.map(({ menu, published, productId, name }) => <tr key={`${published}:${menu.id}:${productId}`}>
          <td>{menu.name}<span className={styles.usageMeta}>{published ? "Pubblicato" : "Bozza"}</span>
            {duplicateNames.has(menu.name) && <span className={styles.usageMeta}>{menu.id}</span>}</td>
          <td>{productHref ? <a href={productHref(menu.id, productId, published)} target="_blank" rel="noopener noreferrer">{name}</a> : name}</td>
        </tr>)}</tbody>
      </table></div> : <p>Non usato nel menu</p>)}
  </details>;
}
