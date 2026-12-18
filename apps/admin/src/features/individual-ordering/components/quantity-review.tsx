import { compatibleUnits, convertQuantity, isMeasureUnit, isQuantity, measureUnits,
  type IndividualIngredient, type InventoryMutation, type MeasureUnit, type QuantitySuggestion } from "@pizzaos/domain";
import styles from "./inventory-ai.module.css";

export type Proposal = { unit: MeasureUnit; productDose: number | null; stock?: number | null; formats?: QuantitySuggestion["formats"]; edits?: (number | null)[] };

export function proposedQuantity({ quantity: value, formats }: QuantitySuggestion): Proposal | null {
  return value && isMeasureUnit(value.unit) && isQuantity(value.productDose) && value.productDose > 0
    ? { unit: value.unit, productDose: value.productDose, formats } : null;
}

function targetStock(item: IndividualIngredient, proposal: Proposal) {
  const from = item.unit ?? "pz";
  if (!item.stock || from === proposal.unit) return item.stock;
  return compatibleUnits(from, proposal.unit) ? convertQuantity(item.stock, from, proposal.unit) : proposal.stock;
}

function formatRows(item: IndividualIngredient, proposal: Proposal) {
  const from = item.unit ?? "pz";
  if (compatibleUnits(from, proposal.unit)) return [];
  return (proposal.formats ?? []).map((format, index) => {
    const ratio = format.expected / (item.productDose || (from === "pz" ? 1 : format.expected));
    const suggested = Math.round(ratio * (proposal.productDose ?? 0) * 1000) / 1000;
    const value = proposal.edits?.[index] === undefined ? suggested : proposal.edits[index];
    return { ...format, value };
  });
}

export function quantityUpdate(item: IndividualIngredient, proposal: Proposal): InventoryMutation["updates"][number] | null {
  const from = item.unit ?? "pz";
  const { unit, productDose } = proposal;
  const stock = targetStock(item, proposal);
  if (!isQuantity(productDose) || !productDose || stock !== null && !isQuantity(stock)
    || item.stock && stock === null) return null;
  const formats = formatRows(item, proposal).map(({ menuId, formatId, expected, value }) => ({ menuId, formatId, expected, value: value ?? 0 }));
  if (formats.some(row => !isQuantity(row.value) || !row.value)) return null;
  return { ...(formats.length ? { formats } : {}), ingredientId: item.id, expectedName: item.name, expectedUnit: from, changes: {
    productDose: { expected: item.productDose ?? null, value: productDose },
    ...(unit === from ? {} : { unit: { expected: from, value: unit }, stock: { expected: item.stock, value: stock } })
  } };
}

function amount(value: number | null | undefined, unit: string) {
  return value == null ? "Da verificare" : value.toLocaleString("it-IT") + " " + unit;
}

export function currentQuantity(item: IndividualIngredient) {
  return amount(item.productDose, item.unit ?? "pz");
}

export function QuantityReview({ item, proposal, onChange, children, stale }: {
  children: React.ReactNode; stale: boolean;
  item: IndividualIngredient; proposal: Proposal | null; onChange: (value: Proposal) => void;
}) {
  const from = item.unit ?? "pz";
  const stock = proposal && targetStock(item, proposal);
  const reenter = proposal && Boolean(item.stock) && !compatibleUnits(from, proposal.unit);
  return <div className={styles.compare}>
    <div><h3>Attuali</h3>
      <div>Unità di misura · {from}</div>
      <div>Quantità necessaria per prodotto · {currentQuantity(item)}</div>
      {item.stock != null && proposal && from !== proposal.unit && <div>Scorta · {amount(item.stock, from)}</div>}
      {children}
    </div>
    <fieldset disabled={stale} className={styles.proposed}><h3>Proposta AI</h3>{!proposal ? "Da verificare manualmente" : <>
      <div className={styles.fields}>
      <label>Unità di misura<select value={proposal.unit} onChange={event => {
        const unit = event.target.value;
        if (!isMeasureUnit(unit)) return;
        const dose = proposal.productDose;
        onChange({ unit, formats: proposal.formats, productDose: dose && compatibleUnits(proposal.unit, unit)
          ? convertQuantity(dose, proposal.unit, unit) ?? null : null });
      }}>{measureUnits.map(unit => <option key={unit}>{unit}</option>)}</select></label>
      <label>Quantità necessaria per prodotto ({proposal.unit})<input type="number" step="0.001" min="0.001"
        value={proposal.productDose ?? ""} onChange={event => onChange({ ...proposal,
          productDose: event.target.value === "" ? null : Number(event.target.value) })} /></label>
      </div>
      {formatRows(item, proposal).map(({ label, expected, value }, index) =>
        <label key={index}>{label} · {amount(expected, from)} → ({proposal.unit})
          <input type="number" step="0.001" min="0.001" value={value ?? ""}
            onChange={event => {
              const edits = (proposal.edits ?? []).slice();
              edits[index] = event.target.value === "" ? null : Number(event.target.value);
              onChange({ ...proposal, edits });
            }} />
        </label>)}
      {reenter ? <label>Scorta ({proposal.unit})<input type="number" min="0" step="0.001"
        value={stock ?? ""} onChange={event => onChange({ ...proposal, stock: event.target.value === "" ? null : Number(event.target.value) })} />
        <small>Inserisci la scorta nella nuova unità.</small></label>
        : stock === undefined ? <p role="alert">Conversione non rappresentabile con tre decimali.</p>
        : stock != null && from !== proposal.unit && <div>Scorta · {amount(stock, proposal.unit)}</div>}
    </>}</fieldset>
  </div>;
}
