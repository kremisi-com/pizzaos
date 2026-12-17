"use client";

import type { DeliveryVehicle, OperationalDepartment, OperationalSettings, OperationalSettingsPatch, OperationalSetup, PlanningDay } from "@pizzaos/domain";
import { useState } from "react";
import { sameStoreValue } from "../../individual-ordering";
import { useUnsavedChanges } from "../../unsaved-changes";
import { defaultDeliveryPlanning } from "@pizzaos/domain";
import { RulePanel, type PanelActions } from "./rule-panel";
import { PlanningFields, SlotFields } from "./planning-fields";
import styles from "./operational-board.module.css";

const vehicles: ReadonlyArray<{ id: DeliveryVehicle; name: string }> = [
  { id: "car", name: "Auto" }, { id: "scooter", name: "Scooter" }, { id: "bike", name: "Bici" }
];

const tabs = ["Cucina", "Consegne", "Fasce orarie", "Turni"];

const symbols = [
  "M6 14a5 5 0 0 1 1-10 6 6 0 0 1 10 0 5 5 0 0 1 1 10v7H6z M6 17h12",
  "M8 17a3 3 0 1 1-6 0 3 3 0 1 1 6 0m14 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0M5 17l5-9 4 9H5m9 0 3-10m2 10L16 4h-3M7 8h4",
  "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2",
  "M13 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M2 21v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2M17 4a4 4 0 0 1 0 7m1 3a5 5 0 0 1 4 5v2"
];

function RuleIcon({ index }: { index: number }) {
  return <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <path d={symbols[index]} />
  </svg>;
}

export function OperationalRules({ setup, busy, canWrite, boardHref, onSave }: {
  setup: OperationalSetup;
  busy: boolean;
  canWrite: boolean;
  boardHref?: string;
  onSave(patch: OperationalSettingsPatch): Promise<OperationalSetup | null>;
}) {
  const [changes, setChanges] = useState<OperationalSettingsPatch>({});
  const [productQuery, setProductQuery] = useState("");
  const [tab, setTab] = useState(0);
  const [guide, setGuide] = useState(false);
  const [panel, setPanel] = useState<{ id: string; before: OperationalSettingsPatch }>();
  const actions: PanelActions = {
    current: panel?.id,
    open: id => setPanel({ id, before: changes }),
    apply: () => setPanel(undefined),
    cancel: () => {
      if (panel) setChanges(panel.before);
      setPanel(undefined);
    }
  };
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
  // A live refresh can unmount the dialog before its cancel event.
  if (panel && (
    (panel.id.startsWith("department-") && !allDepartments.some(item => "department-" + item.id === panel.id)) ||
    (panel.id.startsWith("rider-") && !setup.riders.some(item => "rider-" + item.id === panel.id))
  )) actions.cancel();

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
    actions.open("department-" + id);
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
    if (panel || !dirty || conflicted || busy || !canWrite || allDepartments.length > 0 && !draft.defaultDepartmentId) return;
    if (await onSave(changes)) setChanges({});
  }

  const products = productQuery.trim()
    ? setup.products.filter(product => product.name.toLocaleLowerCase("it-IT").includes(productQuery.trim().toLocaleLowerCase("it-IT")))
    : setup.products.filter(product => draft.products[product.id]);

  const guided = !boardHref;
  const planning = draft.planning ?? defaultDeliveryPlanning();
  const slots = { planning, actions, change: (value: typeof planning) => edit("planning", value) };
  function navigate(index: number) {
    setTab(index);
    document.getElementById("pianificazione")?.scrollIntoView?.({ block: "nearest" });
  }
  return <form className={guided ? styles.guidedRules : styles.rules}
    onSubmit={event => { event.preventDefault(); void save(); }}
    onInvalid={event => {
      const field = event.target;
      if (!(field instanceof HTMLInputElement || field instanceof HTMLSelectElement)) return;
      const section = field.closest<HTMLElement>("[data-rule-tab]");
      if (!section || field.closest("dialog")) return;
      if (!section.hidden && !field.closest("details:not([open])")) return;
      event.preventDefault();
      const first = field.form?.querySelector("input:invalid,select:invalid");
      if (first !== field) return;
      setTab(Number(section.dataset.ruleTab));
      for (let parent = field.parentElement; parent && parent !== section; parent = parent.parentElement) {
        if (parent instanceof HTMLDetailsElement) parent.open = true;
      }
      requestAnimationFrame(() => {
        if (field.isConnected && !section.hidden) field.reportValidity();
      });
    }}>
    <div className={styles.rulesHeading}>
      <h2>Regole della bacheca</h2>
      {boardHref && <a className={styles.button} href={boardHref}>Torna alla bacheca</a>}
    </div>
    <div id="pianificazione" className={styles.ruleBar}>
      <label><input type="checkbox" disabled={busy || !canWrite} checked={planning.enabled}
        onChange={event => edit("planning", { ...planning, enabled: event.target.checked })} />
        {" "}Pianificazione di cucina e consegne</label>
      <button type="button" className={styles.button} aria-pressed={guide}
        onClick={() => { setGuide(!guide); if (!guide) navigate(0); }}>
        Configurazione guidata
      </button>
    </div>
    <nav className={styles.ruleTabs} aria-label="Regole della bacheca">
      {tabs.map((name, i) => <button key={name} type="button" aria-pressed={tab === i}
        onClick={() => navigate(i)}>{guide ? (i + 1) + ". " : <RuleIcon index={i} />}{name}</button>)}
    </nav>
    <fieldset disabled={busy || !canWrite} className={styles.rulesFields}>
      <div hidden={tab !== 0} data-rule-tab="0">
      <section className={styles.overview} aria-labelledby="operational-departments">
        <div className={styles.ruleBar}>
          <h3 id="operational-departments">Reparti e capacità</h3>
          <button type="button" className={styles.primary} onClick={addDepartment}>Aggiungi reparto</button>
        </div>
        {guide && <p>Indica quanto tempo impiega ogni reparto e quante unità prepara insieme.
          Se due reparti usano lo stesso forno, imposta la capacità condivisa.</p>}
        <div>
          {allDepartments.map(department => {
            const otherGroups = new Map(allDepartments.filter(item => item.id !== department.id)
              .map(item => [item.capacityGroup, item.name]));
            const shared = otherGroups.has(department.capacityGroup);
            const id = "department-" + department.id;
            const count = Object.values(draft.categories).filter(value => value === department.id).length;
            return <article key={department.id} className={styles.ruleCard}>
              <span className={styles.emblem}><RuleIcon index={0} /></span>
              <div>
                <h3>{department.name || "Reparto"}</h3>
                {department.batchSize ? department.batchSize + " unità" : "Intera comanda"} · {department.minutes} min
                <small>{shared ? "Condivisa · " + otherGroups.get(department.capacityGroup) : "Autonoma"}
                  {department.oven && " · Usa i forni del Profilo"} · {count} {count === 1 ? "categoria" : "categorie"}</small>
              </div>
              <button type="button" className={styles.button} aria-label={"Modifica " + department.name}
                onClick={() => actions.open(id)}>Modifica</button>
              {actions.current === id && <RulePanel actions={actions} title="Reparto">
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
              <button type="button" className={styles.button} onClick={() => { removeDepartment(department.id); actions.apply(); }}>Rimuovi</button>
            </RulePanel>}</article>;
          })}
        </div>
        {!guide && !allDepartments.length && <p>Indica quanto tempo impiega ogni reparto e quante unità prepara insieme.</p>}
        {allDepartments.length > 0 && <label className={styles.field}>Reparto predefinito
          <DepartmentSelect required departments={allDepartments} value={draft.defaultDepartmentId ?? ""} onChange={value => edit("defaultDepartmentId", value || null)} />
        </label>}
      </section>

      <details className={styles.fold}>
        <summary>Assegnazione categorie</summary>
        {guide && <p>Assegna le categorie ai reparti. Per i prodotti che seguono una preparazione diversa, usa le eccezioni.</p>}
        <div className={styles.mappingGrid}>
          {setup.categories.map(category => <label key={category.id} className={styles.field}>{category.name}
            <DepartmentSelect departments={allDepartments} value={draft.categories[category.id] ?? ""}
              onChange={department => assign("categories", category.id, department)} />
          </label>)}
          {!setup.categories.length && <p>Nessuna categoria disponibile.</p>}
        </div>
        </details>
        {draft.planning?.enabled&&setup.products.map(product=>{
          if(product.sandwichOven===undefined)return null;
          const categories=new Set(product.categoryIds?.flatMap(id=>draft.categories[id]??[]));
          const target=draft.products[product.id]??(categories.size===1?[...categories][0]:undefined);
          const department=draft.departments.find(d=>d.id===target);
          if(!department||!!department.oven===product.sandwichOven)return null;
          return <p key={product.id}>{product.name} in manuale {product.sandwichOven?"occupa":"non occupa"} un posto nel forno.
            In automatico segue il reparto {department.name} e {department.oven?"occupa":"non occupa"} un posto nel forno.</p>;
        })}
        <details className={styles.fold}>
          <summary>Eccezioni per prodotto</summary>
          <label className={styles.field}>Cerca un prodotto
            <input type="search" value={productQuery} onChange={event => setProductQuery(event.target.value)} />
          </label>
          <div className={styles.mappingGrid}>{products.map(product => <label key={product.id} className={styles.field}>{product.name}
            <DepartmentSelect departments={allDepartments} value={draft.products[product.id] ?? ""}
              onChange={department => assign("products", product.id, department)} />
          </label>)}</div>
        </details>
      </div>
      <div hidden={tab !== 2} data-rule-tab="2">
        {guide && <p>Scegli la durata delle fasce normali e flessibili e lo sconto per chi accetta la fascia più ampia.</p>}
        <SlotFields {...slots} delivery={false} />
        <details className={styles.fold}>
        <summary>Priorità ordini</summary>
        <label className={styles.field}>Precedenza a parità di orario di avvio
          <select value={draft.precedence[0] ?? "pickup"}
            onChange={event => edit("precedence", event.target.value === "pickup" ? ["pickup", "delivery"] : ["delivery", "pickup"])}>
            <option value="pickup">Ritiro, poi Consegna</option>
            <option value="delivery">Consegna, poi Ritiro</option>
          </select>
        </label>
        </details>
      </div>
      <div hidden={tab !== 1} data-rule-tab="1">
      <section className={styles.overview} aria-labelledby="operational-riders">
        <h3 id="operational-riders">Rider in servizio</h3>
        {guide && <p>Scegli il mezzo dei rider da inserire nei turni. Se manca un rider, puoi abilitarlo in Consegne.</p>}
        <div className={styles.mappingGrid}>
          {setup.riders.map(rider => {
            const id = "rider-" + rider.id;
            const vehicle = draft.riders.find(shift => shift.riderId === rider.id)?.vehicle;
            return <article key={id} className={styles.ruleCard}>
              <span className={styles.emblem}><RuleIcon index={1} /></span>
              <div><strong>{rider.name}</strong><small>{vehicles.find(v => v.id === vehicle)?.name ?? "Fuori turno"}</small></div>
              <button type="button" className={styles.button} onClick={() => actions.open(id)}>Modifica</button>
              {actions.current === id && <RulePanel actions={actions} title={rider.name}>
              <label className={styles.field}>{rider.name}
            <select value={vehicle ?? ""}
              onChange={event => {
                const vehicle = vehicles.find(option => option.id === event.target.value);
                if(!vehicle) adjustDays(day=>({...day,shifts:day.shifts.filter(s=>s.riderId!==rider.id)}));
                const shifts = draft.riders.filter(shift => shift.riderId !== rider.id);
                edit("riders", vehicle ? [...shifts, { riderId: rider.id, vehicle: vehicle.id }] : shifts);
              }}>
              <option value="">Fuori turno</option>
              {vehicles.map(vehicle => <option value={vehicle.id} key={vehicle.id}>{vehicle.name}</option>)}
            </select>
          </label></RulePanel>}
          </article>;})}
          {!setup.riders.length && <p>Nessun rider disponibile.</p>}
        </div>
      </section>
      <SlotFields {...slots} delivery>
        <label className={styles.field}>Velocità di riserva (km/h)
          <input type="number" required min={1} max={130} step="any" value={draft.fallbackSpeedKmH || ""}
            onChange={event => edit("fallbackSpeedKmH", Number(event.target.value))} />
        </label>
      </SlotFields>
      </div>
      <div hidden={tab !== 3} data-rule-tab="3">
        {guide && <p>Personalizza la settimana tipo o seleziona una data. La pianificazione si attiva solo se la selezioni e salvi.</p>}
        <PlanningFields draft={draft} setup={setup} edit={edit} />
      </div>
      {guide && <div className={styles.ruleBar}>
        {tab > 0 && <button type="button" className={styles.button} onClick={() => navigate(tab - 1)}>Indietro</button>}
        {tab < 3 ? <button type="button" className={styles.primary} onClick={() => navigate(tab + 1)}>Continua</button>
          : <button type="button" className={styles.button} onClick={() => setGuide(false)}>Applica</button>}
      </div>}
      {dirty && <footer className={styles.save}>
        {conflicted && <p role="alert">Le regole sono cambiate durante la modifica. Verifica la configurazione prima di riprovare.</p>}
        <button className={styles.button} type="button" onClick={() => setChanges({})}>Annulla modifiche</button>
        <button className={styles.primary} type="submit" disabled={!dirty || conflicted}>Salva regole</button>
      </footer>}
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
