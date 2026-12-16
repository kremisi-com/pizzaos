"use client";

import type { DeliveryVehicle, OperationalDepartment, OperationalSettings, OperationalSettingsPatch, OperationalSetup, PlanningDay } from "@pizzaos/domain";
import { useState } from "react";
import { sameStoreValue } from "../../individual-ordering";
import { useUnsavedChanges } from "../../unsaved-changes";
import { PlanningFields } from "./planning-fields";
import styles from "./operational-board.module.css";

const vehicles: ReadonlyArray<{ id: DeliveryVehicle; name: string }> = [
  { id: "car", name: "Auto" }, { id: "scooter", name: "Scooter" }, { id: "bike", name: "Bici" }
];

export function OperationalRules({ setup, busy, canWrite, boardHref, onSave }: {
  setup: OperationalSetup;
  busy: boolean;
  canWrite: boolean;
  boardHref?: string;
  onSave(patch: OperationalSettingsPatch): Promise<OperationalSetup | null>;
}) {
  const [changes, setChanges] = useState<OperationalSettingsPatch>({});
  const [productQuery, setProductQuery] = useState("");
  const draft = { ...setup.settings };
  (Object.keys(changes) as (keyof OperationalSettings)[]).forEach(key => {
    function apply<K extends keyof OperationalSettings>(field: K) {
      const change = changes[field];
      if (change) draft[field] = change.value;
    }
    apply(key);
  });
  const dirty = Object.keys(changes).length > 0;
  useUnsavedChanges(dirty || busy);
  const conflicted = (Object.keys(changes) as (keyof OperationalSettings)[]).some(field => {
    const change = changes[field];
    return Boolean(change && !sameStoreValue(change.expected, setup.settings[field]) && !sameStoreValue(change.value, setup.settings[field]));
  });
  const allDepartments = draft.departments;

  function edit<K extends keyof OperationalSettings>(field: K, value: OperationalSettings[K]) {
    setChanges(previous => {
      const edit = previous[field];
      const expected = edit ? edit.expected : setup.settings[field];
      if (!sameStoreValue(expected, value) && !sameStoreValue(setup.settings[field], value)) {
        return { ...previous, [field]: { expected, value } };
      }
      const next = { ...previous };
      delete next[field];
      return next;
    });
  }

  function editDepartment(id: string, change: Partial<OperationalDepartment>) {
    edit("departments", allDepartments.map(department => department.id === id ? { ...department, ...change } : department));
  }

  function adjustDays(transform:(day:PlanningDay)=>PlanningDay) {
    if(draft.week) edit("week",draft.week.map(transform));
    if(draft.exceptions) edit("exceptions",Object.fromEntries(Object.entries(draft.exceptions).map(([date,day])=>[date,transform(day)])));
  }

  function removeDepartment(id: string) {
    adjustDays(day=>({...day,unavailable:day.unavailable.filter(value=>value!==id)}));
    edit("departments", allDepartments.filter(department => department.id !== id));
    if (draft.defaultDepartmentId === id) edit("defaultDepartmentId", null);
    edit("categories", Object.fromEntries(Object.entries(draft.categories).filter(([, department]) => department !== id)));
    edit("products", Object.fromEntries(Object.entries(draft.products).filter(([, department]) => department !== id)));
  }

  function addDepartment() {
    const id = crypto.randomUUID();
    edit("departments", [...allDepartments, { id, capacityGroup: id, name: "", minutes: 0, batchSize: null }]);
    if (allDepartments.length === 0) edit("defaultDepartmentId", id);
  }

  function assign(field: "categories" | "products", id: string, department: string) {
    const assignments = { ...draft[field] };
    if (department) assignments[id] = department;
    else delete assignments[id];
    edit(field, assignments);
  }

  async function save() {
    if (!dirty || conflicted || busy || !canWrite || allDepartments.length > 0 && !draft.defaultDepartmentId) return;
    if (await onSave(changes)) setChanges({});
  }

  const products = productQuery.trim()
    ? setup.products.filter(product => product.name.toLocaleLowerCase("it-IT").includes(productQuery.trim().toLocaleLowerCase("it-IT")))
    : setup.products.filter(product => draft.products[product.id]);

  const guided = !boardHref;
  return <form className={guided ? styles.guidedRules : styles.rules} onSubmit={event => { event.preventDefault(); void save(); }}>
    <div className={styles.rulesHeading}><h2>Regole della bacheca</h2>{boardHref && <a className={styles.button} href={boardHref}>Torna alla bacheca</a>}</div>
    <fieldset disabled={busy || !canWrite} className={styles.rulesFields}>
      <section className={styles.panel} aria-labelledby="operational-departments">
        <h3 id="operational-departments">Reparti e capacità</h3>
        {guided && <p>Indica quanto tempo impiega ogni reparto e quante unità prepara insieme.
          Se due reparti usano lo stesso forno, imposta la capacità condivisa.</p>}
        <div className={styles.departmentRows}>
          {allDepartments.map(department => {
            const otherGroups = new Map(allDepartments.filter(item => item.id !== department.id)
              .map(item => [item.capacityGroup, item.name]));
            const shared = otherGroups.has(department.capacityGroup);
            return <div key={department.id} className={styles.departmentRow}>
              <label className={styles.field}>Reparto
                <input required maxLength={80} value={department.name} onChange={event => editDepartment(department.id, { name: event.target.value })} />
              </label>
              <label className={styles.field}>Capacità
                <select value={shared ? department.capacityGroup : ""}
                  onChange={event => editDepartment(department.id, { capacityGroup: event.target.value || crypto.randomUUID() })}>
                  <option value="">Autonoma</option>
                  {[...otherGroups].map(([group, name]) => <option value={group} key={group}>Condivisa · {name}</option>)}
                </select>
              </label>
              <label className={styles.field}>Minuti per lotto
                <input type="number" required min={1} max={240} value={department.minutes || ""}
                  onChange={event => editDepartment(department.id, { minutes: Number(event.target.value) })} />
              </label>
              <label className={styles.field}>Unità per lotto
                <input type="number" min={1} max={1000} value={department.batchSize ?? ""}
                  placeholder="Intera comanda" onChange={event => editDepartment(department.id, {
                    batchSize: event.target.value ? Number(event.target.value) : null
                  })} />
              </label>
              <label><input type="checkbox" checked={!!department.oven} onChange={event=>{
                const checked=event.target.checked;
                edit("departments",allDepartments.map(item=>({...item,oven:checked && item.id===department.id})));
              }}/>Usa i forni del Profilo</label>
              <button type="button" className={styles.button} onClick={() => removeDepartment(department.id)}>Rimuovi</button>
            </div>;
          })}
        </div>
        <button type="button" className={styles.button} onClick={addDepartment}>Aggiungi reparto</button>
        {allDepartments.length > 0 && <label className={styles.field}>Reparto predefinito
          <DepartmentSelect required departments={allDepartments} value={draft.defaultDepartmentId ?? ""} onChange={value => edit("defaultDepartmentId", value || null)} />
        </label>}
      </section>

      <section className={styles.panel} aria-labelledby="operational-mapping">
        <h3 id="operational-mapping">Smistamento per reparto</h3>
        {guided && <p>Assegna le categorie ai reparti. Per i prodotti che seguono una preparazione diversa, usa le eccezioni.</p>}
        <div className={styles.mappingGrid}>
          {setup.categories.map(category => <label key={category.id} className={styles.field}>{category.name}
            <DepartmentSelect departments={allDepartments} value={draft.categories[category.id] ?? ""}
              onChange={department => assign("categories", category.id, department)} />
          </label>)}
          {!setup.categories.length && <p>Nessuna categoria disponibile.</p>}
        </div>
        {draft.planning?.enabled&&setup.products.map(product=>{
          if(product.sandwichOven===undefined)return null;
          const categories=new Set(product.categoryIds?.flatMap(id=>draft.categories[id]??[]));
          const target=draft.products[product.id]??(categories.size===1?[...categories][0]:undefined);
          const department=draft.departments.find(d=>d.id===target);
          if(!department||!!department.oven===product.sandwichOven)return null;
          return <p key={product.id}>{product.name} in manuale {product.sandwichOven?"occupa":"non occupa"} un posto nel forno.
            In automatico segue il reparto {department.name} e {department.oven?"occupa":"non occupa"} un posto nel forno.</p>;
        })}
        <details>
          <summary>Eccezioni per prodotto</summary>
          <label className={styles.field}>Cerca un prodotto
            <input type="search" value={productQuery} onChange={event => setProductQuery(event.target.value)} />
          </label>
          <div className={styles.mappingGrid}>{products.map(product => <label key={product.id} className={styles.field}>{product.name}
            <DepartmentSelect departments={allDepartments} value={draft.products[product.id] ?? ""}
              onChange={department => assign("products", product.id, department)} />
          </label>)}</div>
        </details>
      </section>

      <section className={styles.panel} aria-labelledby="operational-priority">
        <h3 id="operational-priority">Priorità ordini</h3>
        <label className={styles.field}>Precedenza a parità di orario di avvio
          <select value={draft.precedence[0] ?? "pickup"}
            onChange={event => edit("precedence", event.target.value === "pickup" ? ["pickup", "delivery"] : ["delivery", "pickup"])}>
            <option value="pickup">Ritiro, poi Consegna</option>
            <option value="delivery">Consegna, poi Ritiro</option>
          </select>
        </label>
      </section>

      <section className={styles.panel} aria-labelledby="operational-riders">
        <h3 id="operational-riders">Rider in servizio</h3>
        {guided && <p>Scegli il mezzo dei rider da inserire nei turni. Se manca un rider, puoi abilitarlo in Consegne.</p>}
        <div className={styles.mappingGrid}>
          {setup.riders.map(rider => <label key={rider.id} className={styles.field}>{rider.name}
            <select value={draft.riders.find(shift => shift.riderId === rider.id)?.vehicle ?? ""}
              onChange={event => {
                const vehicle = vehicles.find(option => option.id === event.target.value);
                if(!vehicle) adjustDays(day=>({...day,shifts:day.shifts.filter(s=>s.riderId!==rider.id)}));
                const shifts = draft.riders.filter(shift => shift.riderId !== rider.id);
                edit("riders", vehicle ? [...shifts, { riderId: rider.id, vehicle: vehicle.id }] : shifts);
              }}>
              <option value="">Fuori turno</option>
              {vehicles.map(vehicle => <option value={vehicle.id} key={vehicle.id}>{vehicle.name}</option>)}
            </select>
          </label>)}
          {!setup.riders.length && <p>Nessun rider disponibile.</p>}
        </div>
        <label className={styles.field}>Velocità di riserva (km/h)
          <input type="number" required min={1} max={130} step="any" value={draft.fallbackSpeedKmH || ""}
            onChange={event => edit("fallbackSpeedKmH", Number(event.target.value))} />
        </label>
      </section>
      <PlanningFields draft={draft} setup={setup} edit={edit} />
      <footer className={styles.save}>
        {conflicted && <p role="alert">Le regole sono cambiate durante la modifica. Verifica la configurazione prima di riprovare.</p>}
        {dirty && <button className={styles.button} type="button" onClick={() => setChanges({})}>Annulla modifiche</button>}
        <button className={styles.primary} type="submit" disabled={!dirty || conflicted}>Salva regole</button>
      </footer>
    </fieldset>
  </form>;
}

function DepartmentSelect({ departments, value, required, onChange }: {
  departments: OperationalDepartment[];
  value: string;
  required?: boolean;
  onChange(id: string): void;
}) {
  return <select value={value} required={required} onChange={event => onChange(event.target.value)}>
    <option value="">{required ? "Scegli un reparto" : "Automatico"}</option>
    {departments.map(department => <option key={department.id} value={department.id}>{department.name}</option>)}
  </select>;
}
