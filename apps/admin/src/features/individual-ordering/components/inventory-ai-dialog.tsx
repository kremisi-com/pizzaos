import type { IndividualIngredient, InventoryApi, InventoryMutation, MenuFoodInformation } from "@pizzaos/domain";
import { compatibleUnits, menuAllergenKey } from "@pizzaos/domain";
import { useEffect, useRef, useState } from "react";
import { currentQuantity, proposedQuantity, quantityUpdate, QuantityReview, type Proposal } from "./quantity-review";
import { MenuFoodFields } from "../../catalog";
import { duplicateIngredientIds } from "../inventory-filters";
import { sameStoreValue } from "../store-comparison";
import styles from "./inventory-ai.module.css";
import page from "./individual-operations.module.css";

type Food = MenuFoodInformation;
const empty: Food = { contains: [], mayContain: [] };
type Row = { item: IndividualIngredient; proposal: Food | null; quantity: Proposal | null; verified: boolean | null };
const groups = [["contains", "Contiene"], ["mayContain", "Può contenere"]] as const;

function Declaration({ food, compare, removed }: { food: Food; compare?: Food; removed?: boolean }) {
  return <div>{groups.map(([key, title]) => <div key={key}>
    <strong>{title}</strong>{" "}
    {food[key].length ? food[key].map(value => {
      const changed = compare && !compare[key].some(other => menuAllergenKey(other) === menuAllergenKey(value));
      return <span key={value} className={styles.tag}>{changed
        ? removed ? <del>− {value}</del> : <ins>+ {value}</ins>
        : value}</span>;
    }) : "—"}
  </div>)}</div>;
}

interface Props {
  ingredients: IndividualIngredient[];
  storeId: string;
  quantities?: boolean;
  revisionChanged?: boolean;
  generate: InventoryApi["suggestAllergens"] | InventoryApi["suggestQuantities"];
  onConfirm: (updates: InventoryMutation["updates"]) => Promise<void>;
  onClose: () => void;
}

export function InventoryAiDialog({ ingredients, storeId, generate, onConfirm, onClose, quantities, revisionChanged }: Props) {
  const title = quantities ? "Unità e Quantità AI" : "Allergeni AI";
  const dialog = useRef<HTMLDialogElement>(null);
  const mounted = useRef(false);
  const [inventory] = useState(ingredients);
  const [invalidated, setInvalidated] = useState<Set<string>>(() => new Set());
  const duplicates = duplicateIngredientIds(inventory);
  const label = (item: IndividualIngredient) => duplicates.has(item.id) ? `${item.name} (${item.id})` : item.name;
  const [selected, setSelected] = useState<string[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [progress, setProgress] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const loading = progress !== null;
  useEffect(() => {
    const modal = dialog.current;
    const opener = document.activeElement;
    mounted.current = true;
    if (modal?.showModal) modal.showModal();
    else modal?.setAttribute("open", "");
    return () => {
      mounted.current = false;
      modal?.close?.();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);

  async function start() {
    setProgress(0);
    setError("");
    const items = inventory.filter(item => selected.includes(item.id));
    const review: Row[] = [];
    let failures = 0;
    for (let i = 0; i < items.length; i += 20) {
      const batch = items.slice(i, i + 20);
      const results = await generate(storeId, batch.map(item => item.id)).catch(() => {
        failures += batch.length;
        return [];
      });
      if (!mounted.current) return;
      for (const item of batch) {
        const matches = results.filter(result => result.ingredientId === item.id && result.name === item.name);
        const result = matches.length === 1 ? matches[0] : null;
        review.push({ item, verified: null,
          proposal: result && "food" in result && !quantities ? result.food : null,
          quantity: result && "quantity" in result && quantities ? proposedQuantity(result) : null });
      }
      setProgress(review.length);
    }
    if (failures) setError("Generazione AI non disponibile per alcuni ingredienti. Riprova più tardi.");
    if (failures < items.length) setRows(review);
    setProgress(null);
  }

  function change(row: Row, patch: Partial<Row>) {
    setRows(current => current.map(entry => entry === row ? { ...entry, ...patch } : entry));
  }
  const latest = new Map(ingredients.map(item => [item.id, item]));
  function stale({ item, quantity }: Row) {
    const current = latest.get(item.id);
    if (!current || current.name !== item.name) return true;
    if (!quantities) return !sameStoreValue(current.food ?? empty, item.food ?? empty);
    return (current.unit ?? "pz") !== (item.unit ?? "pz") || current.productDose !== item.productDose
      || Boolean(quantity && quantity.unit !== (item.unit ?? "pz") && (revisionChanged || current.stock !== item.stock));
  }
  const newlyStale = rows.filter(row => !invalidated.has(row.item.id) && stale(row));
  if (newlyStale.length) setInvalidated(new Set([...invalidated, ...newlyStale.map(row => row.item.id)]));
  const blocked = rows.some(row => row.verified && invalidated.has(row.item.id));
  function updateFor({ item, quantity, proposal }: Row): InventoryMutation["updates"][number] | null {
    if (quantities) return quantity && quantityUpdate(item, quantity);
    return proposal && !sameStoreValue(item.food ?? empty, proposal)
      ? { ingredientId: item.id, expectedName: item.name, changes: { food: { expected: item.food ?? empty, value: proposal } } }
      : null;
  }
  const missing = rows.filter(row => row.verified === null).length;
  function eligible(row: Row) {
    return !invalidated.has(row.item.id) && Boolean(updateFor(row));
  }
  const updates = rows.flatMap(row => {
    if (!row.verified) return [];
    const update = updateFor(row);
    if (!update) return [];
    const { unit, productDose } = update.changes;
    return !unit && productDose && productDose.expected === productDose.value ? [] : [update];
  });
  const disabled = saving || blocked || (quantities ? missing > 0 : !updates.length);
  async function save() {
    if (disabled) return;
    if (!updates.length) return onClose();
    setSaving(true);
    setError("");
    try {
      await onConfirm(updates);
      if (mounted.current) onClose();
    } catch {
      if (mounted.current) setError(updates.some(({ changes: { unit } }) => unit && !compatibleUnits(unit.expected, unit.value))
        ? "Salvataggio non confermato. Riapri Unità e Quantità AI per aggiornare i formati."
        : "Salvataggio non confermato. Controlla se gli ingredienti sono cambiati prima di riprovare.");
    } finally { if (mounted.current) setSaving(false); }
  }
  return <dialog ref={dialog} className={`${page.page} ${styles.modal} ${quantities && rows.length ? styles.quantities : ""}`} aria-label={title}
    onCancel={event => { event.preventDefault(); if (!saving) onClose(); }}>
    <header><h2>{title}</h2>
      <button type="button" className={page.secondary} disabled={saving} aria-label="Chiudi" onClick={onClose}>×</button>
    </header>
    {rows.length ? quantities
      ? <>
        <p>Al salvataggio, solo i prodotti verificati useranno i valori proposti.</p>
        <div className={styles.key}>
          <span><b><i aria-hidden="true">✓</i> Verificato</b> — Usa la proposta</span>
          <span><b><i aria-hidden="true">✓</i> Non verificato</b> — Mantieni i valori attuali</span>
        </div>
      </>
      : <p>Verifica ogni proposta sulle etichette e sulle schede dei fornitori. Il nome da solo non conferma le tracce. Le voci barrate verranno rimosse.</p>
      : <label className={styles.all}>Seleziona tutti<input type="checkbox" disabled={loading || !inventory.length}
        checked={inventory.length > 0 && selected.length === inventory.length}
        onChange={event => setSelected(event.target.checked ? inventory.map(item => item.id) : [])} /></label>}
    <div className={styles.list}>
      {!rows.length ? inventory.map(item => {
        const food = item.food ?? empty;
        return <div className={styles.line} key={item.id}>
          {quantities ? <div>{label(item)} · {currentQuantity(item)}</div>
          : <details><summary>{item.name}<span>{food.contains.length + food.mayContain.length}</span></summary>
            {duplicates.has(item.id) && <small>{item.id}</small>}
            <Declaration food={food} />
          </details>}
          <input type="checkbox" aria-label={label(item)} checked={selected.includes(item.id)} disabled={loading}
            onChange={event => setSelected(event.target.checked ? [...selected, item.id] : selected.filter(id => id !== item.id))} />
        </div>;
      }) : rows.map(row => {
        const { item, proposal, verified } = row;
        const before = item.food ?? empty;
        const changed = invalidated.has(item.id);
        return <fieldset key={item.id} disabled={saving || (changed && (!quantities || verified === true))} className={styles.review}>
          <legend>{label(item)}</legend>
          {changed && <p role="alert">Ingrediente modificato. Riapri {title} per aggiornarlo.</p>}
          {quantities ? <QuantityReview stale={changed} item={item} proposal={row.quantity}
            onChange={quantity => change(row, { quantity, verified: verified === false ? false : null })}>
            <div className={styles.choices}>
              {([true, false] as const).map(value => {
                const text = value ? "Verificato" : "Non verificato";
                return <label key={text}>
                  <input type="checkbox" aria-label={text + " " + label(item)} checked={verified === value}
                    disabled={value && !eligible(row)}
                    onChange={event => change(row, { verified: event.target.checked ? value : null })} />
                  {text}
                </label>;
              })}
            </div>
          </QuantityReview> :
          <div className={styles.compare}>
            <div><h3>Attuali</h3><Declaration food={before} compare={proposal ?? undefined} removed /></div>
            <div><h3>Proposta AI</h3>{proposal ? <Declaration food={proposal} compare={before} /> : "Da verificare manualmente"}</div>
          </div>}
          {proposal && <MenuFoodFields food={proposal} additional={[...before.contains, ...before.mayContain]}
            onChange={food => change(row, { proposal: food, verified: false })} />}
          {!quantities && !changed && updateFor(row) && <label className={styles.verify}>Verificato
            <input type="checkbox" aria-label={`Verificato ${label(item)}`} checked={Boolean(verified)}
              onChange={event => change(row, { verified: event.target.checked })} /></label>}
        </fieldset>;
      })}
    </div>
    {error && <p role="alert">{error}</p>}
    {quantities && rows.length > 0 && <p className={styles.hint}><strong>Prodotti Verificati</strong> seleziona solo le righe ancora senza scelta.</p>}
    <footer><span role="status">{rows.length ? `${quantities ? rows.length - missing : updates.length} / ${rows.length}` :
      loading ? `Generazione… ${progress} / ${selected.length}` : `${selected.length} / ${inventory.length}`}</span>
      {rows.length ? <>
        {quantities && <button type="button" className={page.secondary}
          disabled={saving || !rows.some(row => row.verified === null && eligible(row))}
          onClick={() => setRows(current => current.map(row =>
            row.verified === null && eligible(row) ? { ...row, verified: true } : row))}>Prodotti Verificati</button>}
        <div className={styles.submit}>
          {quantities && missing > 0 && <strong>{missing} {missing === 1 ? "mancante" : "mancanti"}</strong>}
          <button type="button" disabled={disabled} onClick={() => void save()}>Conferma e salva</button>
        </div>
      </>
        : <button className={styles.ai} type="button" disabled={!selected.length || loading} onClick={() => void start()}>Genera Tramite AI</button>}
    </footer>
  </dialog>;
}
