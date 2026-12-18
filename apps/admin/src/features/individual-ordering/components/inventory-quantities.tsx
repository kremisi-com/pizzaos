import { isQuantity, type IndividualIngredient } from "@pizzaos/domain";
import styles from "./individual-operations.module.css";

export function InventoryQuantities({ ingredient, index, reserved, onChange }: {
  ingredient: IndividualIngredient;
  index: number;
  reserved: number;
  onChange: (change: Partial<Pick<IndividualIngredient, "stock" | "productDose">>) => void;
}) {
  const { stock, productDose, unit = "pz" } = ingredient;
  const name = ingredient.name || index + 1;
  const count = isQuantity(stock) && isQuantity(productDose) && productDose > 0
    ? Math.max(0, Math.floor((Math.round(stock * 1000) - Math.round(reserved * 1000)) / Math.round(productDose * 1000)))
    : null;
  function field(key: "stock" | "productDose", label: string) {
    return <label>{label}<span className={styles.measuredQuantity}>
      <input type="number" aria-label={key === "stock" ? label : label + " " + name}
        min={key === "stock" ? 0 : 0.001} step="0.001" placeholder="Da verificare" value={ingredient[key] ?? ""}
        onChange={event => onChange({ [key]: event.target.value === "" ? null : Number(event.target.value) })} />
      <span>{unit}</span>
    </span></label>;
  }
  return <>
    {field("stock", "Scorta " + name)}
    {field("productDose", "Quantità necessaria per prodotto")}
    {count !== null && <small className={styles.stockEstimate} aria-live="polite">
      Scorta disponibile per circa <strong>{count.toLocaleString("it-IT")} {count === 1 ? "prodotto" : "prodotti"}</strong>
    </small>}
  </>;
}
