"use client";

import { collectionMethods } from "../../collection-methods";

import { OrderNoteLabel, OrderNoteInput } from "@pizzaos/ui";
import {
  fulfillmentWindow, type DeliveryAddressSuggestion, type IndividualCart, type IndividualDeliveryAddress,
  type IndividualLine, type IndividualOrder, type IndividualQuote, type IndividualStore,
  type OperatorOrderInput, type OperatorOrderPreview
} from "@pizzaos/domain";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { EditorBoundary, useUnsavedChanges } from "../../unsaved-changes";
import { money } from "./operational-order-details";
import { channels } from "./order-channel";
import { ComposerLine, newLine } from "./composer-line";
import styles from "./order-composer.module.css";

export interface OrderComposerApi {
  operatorContact(storeId: string, phone: string): Promise<{ name: string; addresses: IndividualDeliveryAddress[] } | null>;
  previewOperatorOrder(input: OperatorOrderPreview): Promise<IndividualQuote>;
  createOperatorOrder(input: OperatorOrderInput): Promise<IndividualOrder>;
  readOperatorOrder(storeId: string, key: string): Promise<IndividualOrder | null>;
  searchDeliveryAddresses(storeId: string, query: string): Promise<DeliveryAddressSuggestion[]>;
}

export type OrderComposerProps = {
  api: OrderComposerApi;
  store: IndividualStore;
  surface: OperatorOrderPreview["surface"];
  disabled: boolean;
  onCreated(): void;
};

type Props = OrderComposerProps & { editing?: IndividualOrder; closeEdit?: () => void };
const unavailable = "Il servizio non è disponibile. Riprova tra poco.";
const problem = (e: unknown) => e instanceof Error ? e.message : unavailable;

export function OrderComposer(props: Props) {
  const [open, setOpen] = useState(false);
  return <>
    <button className={styles.trigger} disabled={props.disabled} type="button" onClick={() => setOpen(true)}>Nuovo ordine</button>
    {(open || props.editing) && createPortal(<EditorBoundary>{discard =>
      <Editor key={props.editing?.id ?? props.store.id} {...props} discard={discard} close={() => { props.closeEdit?.(); setOpen(false); }} />
    }</EditorBoundary>, document.body)}
  </>;
}

function Editor({ editing, store, surface, api, disabled, onCreated, discard, close }: Props & { discard(): boolean; close(): void }) {
  const modal = useRef<HTMLDialogElement>(null);
  const alive = useRef(false);
  const writing = useRef(false);
  const title = editing ? "Modifica ordine" : "Nuovo ordine";
  const original = editing && fulfillmentWindow(editing);
  const group = !!editing?.settlement;
  const [channel, setChannel] = useState<keyof typeof channels>("phone");
  const [mode, setMode] = useState<IndividualCart["mode"]>(editing?.cart.mode ?? "pickup");
  const [query, setQuery] = useState("");
  const [section, setSection] = useState("");
  const [manualName, setName] = useState<string>();
  const [contact, setContact] = useState<Awaited<ReturnType<OrderComposerApi["operatorContact"]>>>(null);
  const name = manualName ?? contact?.name ?? "";
  const lookupVersion = useRef(0);
  const [contactError, setContactError] = useState("");
  const [finding, setFinding] = useState(false);
  const [savedAddress, setSavedAddress] = useState(false);
  const [phone, setPhone] = useState("");
  const [external, setExternal] = useState(false);
  const canCollectExternally = collectionMethods(store.cashOnly).includes("external");
  const [addressQuery, setAddressQuery] = useState(editing?.cart.address?.text ?? "");
  const [address, setAddress] = useState<IndividualDeliveryAddress | undefined>(editing?.cart.address);
  const [suggestions, setSuggestions] = useState<DeliveryAddressSuggestion[]>([]);
  const [addressError, setAddressError] = useState("");
  const [deliveryInstructions, setDeliveryInstructions] = useState(editing?.cart.deliveryInstructions ?? "");
  const [notes, setNotes] = useState(editing?.notes ?? "");
  const [lines, setLines] = useState<IndividualLine[]>(editing?.cart.lines ?? []);
  const [slotId, setSlotId] = useState(original?.slotId ?? "");
  const [selectedDate, setSelectedDate] = useState(() => original
    ? new Intl.DateTimeFormat("sv-SE", { timeZone: store.timeZone ?? "Europe/Rome" }).format(Date.parse(original.slotStartsAt)) : "");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [uncertain, setUncertain] = useState<OperatorOrderInput>();
  const [preview, setPreview] = useState<{ request: OperatorOrderPreview; quote?: IndividualQuote; error?: string }>();
  const dirty = editing ? (lines !== editing.cart.lines || deliveryInstructions !== (editing.cart.deliveryInstructions ?? "") || notes !== editing.notes || slotId !== original?.slotId || address !== editing.cart.address)
    : !!(lines.length || name || phone || notes || deliveryInstructions || addressQuery || external);
  useUnsavedChanges(dirty || pending || !!uncertain);
  useEffect(() => {
    alive.current = true;
    const element = modal.current;
    element?.showModal();
    return () => { alive.current = false; element?.close(); };
  }, []);
  const timeZone = store.timeZone ?? "Europe/Rome";
  const date = new Intl.DateTimeFormat("sv-SE", { timeZone });
  const hour = new Intl.DateTimeFormat("it-IT", { timeZone, hour: "2-digit", minute: "2-digit" });
  const today = date.format(new Date());
  const slots = store.slots.filter(slot => (!slot.service || slot.service === mode) &&
    Date.parse(slot.endsAt ?? slot.startsAt) > Date.now());
  if (original && !slots.some(slot => slot.id === original.slotId)) {
    slots.unshift({ id: original.slotId, startsAt: original.slotStartsAt, endsAt: original.slotEndsAt, capacity: 0 });
  }
  const dates = [...new Set(slots.map(s => date.format(Date.parse(s.startsAt))))].sort();
  const day = surface === "board" ? today : selectedDate || dates[0];
  const windows = slots.filter(s => date.format(Date.parse(s.startsAt)) === day);
  const selected = windows.find(slot => slot.id === slotId);
  const selectedId = selected?.id;
  const request = useMemo<OperatorOrderPreview | undefined>(() => {
    if (!selectedId || !lines.length || (mode === "delivery" && !address)) return;
    return {
      surface,
      ...(editing && { edit: { orderId: editing.id, expectedRevision: editing.revision } }),
      cart: { storeId: store.id, mode, lines, notes, slotId: selectedId, ...(mode === "delivery" && { address, deliveryInstructions }),
        ...(editing?.cart.flexibleSlotId && original?.slotId === selectedId && { flexibleSlotId: editing.cart.flexibleSlotId }) }
    };
  }, [store.id, surface, selectedId, mode, lines, notes, deliveryInstructions, address, editing, original?.slotId]);
  const current = preview?.request === request ? preview : undefined;
  const quote = current?.quote;
  const [acknowledging, setAcknowledging] = useState<IndividualQuote>();
  const warning = quote?.operatorWarning;
  const impact = quote?.editImpact;
  const started = !!impact?.started.length || editing?.status === "preparing";
  const needsConfirmation = !!(warning || started || impact?.settlementRequired);
  const acknowledged = needsConfirmation && acknowledging === quote;
  const [settled, setSettled] = useState<IndividualQuote>();
  const missingSettlement = !!impact?.settlementRequired && settled !== quote;

  useEffect(() => {
    if (!request) return;
    let active = true;
    const timer = setTimeout(() => {
      void api.previewOperatorOrder(request).then(result => {
        if (active) setPreview({ request, quote: result });
      }, failure => {
        if (active) setPreview({ request, error: problem(failure) });
      });
    }, 180);
    return () => { active = false; clearTimeout(timer); };
  }, [api, request]);

  useEffect(() => {
    if (mode !== "delivery" || address || addressQuery.trim().length < 3) return;
    let active = true;
    const timer = setTimeout(() => {
      void api.searchDeliveryAddresses(store.id, addressQuery.trim()).then(result => {
        if (active) setSuggestions(result);
      }, failure => { if (active) setAddressError(problem(failure)); });
    }, 320);
    return () => { active = false; clearTimeout(timer); };
  }, [addressQuery, address, api, mode, store.id]);

  function changePhone(value: string) {
    ++lookupVersion.current;
    setPhone(value);
    setContact(null);
    setContactError("");
    setFinding(false);
    if (savedAddress) {
      setSavedAddress(false);
      setAddress(undefined);
      setAddressQuery("");
    }
  }

  async function lookup() {
    const digits = phone.replace(/\D/g, "");
    if (digits.length < 6 || digits.length > 15 || writing.current || uncertain) return;
    const version = ++lookupVersion.current;
    setFinding(true);
    setContactError("");
    try {
      const match = await api.operatorContact(store.id, phone.trim());
      if (alive.current && version === lookupVersion.current) setContact(match);
    } catch (failure) {
      if (alive.current && version === lookupVersion.current) setContactError(problem(failure));
    } finally {
      if (alive.current && version === lookupVersion.current) setFinding(false);
    }
  }

  function finish() {
    if (alive.current) { close(); onCreated(); }
  }
  async function submit() {
    if (disabled || finding || writing.current || (!uncertain && (external && !canCollectExternally || !(request && quote)))) return;
    if (!uncertain && needsConfirmation && !acknowledged) {
      setAcknowledging(quote);
      return;
    }
    writing.current = true;
    setPending(true);
    setError("");
    try {
      if (uncertain) {
        const saved = await api.readOperatorOrder(store.id, uncertain.idempotencyKey);
        if (!alive.current) return;
        if (saved) { finish(); return; }
      }
      const input = uncertain ?? (request && quote ? {
        ...request, fingerprint: quote.fingerprint, idempotencyKey: crypto.randomUUID(),
        channel: editing ? editing.operator?.channel ?? "online" : channel,
        ...(name.trim() && { name: name.trim() }), ...(phone.trim() && { phone: phone.trim() }),
        ...(external && { collectedExternally: true }),
        ...(warning && acknowledged && { confirmOverride: true }),
        ...(started && acknowledged && { confirmWork: true }),
        ...(impact?.settlementRequired && settled === quote && { settledDifferenceCents: impact.differenceCents })
      } : undefined);
      if (!input) return;
      try {
        await api.createOperatorOrder(input);
        finish();
      } catch (failure) {
        if (!alive.current) return;
        if (failure instanceof Error && "uncertain" in failure && failure.uncertain === false) {
          setUncertain(undefined);
          setLines(previous => [...previous]);
          setError(problem(failure));
          return;
        }
        setUncertain(input);
        setError(problem(failure));
        if (await api.readOperatorOrder(store.id, input.idempotencyKey)) finish();
      }
    } catch (failure) {
      if (alive.current) setError(problem(failure));
    } finally {
      writing.current = false;
      if (alive.current) setPending(false);
    }
  }

  const sections = store.menu?.sections.filter(item => !item.hidden) ?? [];
  const category = sections.find(item => item.id === section);
  const products = store.products.filter(item => !item.goldenOnly && item.standaloneAvailable !== false &&
    (!store.menu || (category ? [category] : sections).some(group => group.productIds.includes(item.id))) && item.name.toLowerCase().includes(query.trim().toLowerCase()));
  function cancel() {
    if (!writing.current && discard()) close();
  }
  return <dialog ref={modal} aria-label={title} className={styles.dialog}
    onCancel={event => { event.preventDefault(); cancel(); }}>
    <header className={styles.row}><h2>{title}</h2>
      <button type="button" onClick={cancel} disabled={pending}>Chiudi</button>
    </header>
    <fieldset className={styles.columns} disabled={pending || !!uncertain}>
      {group ? <section>
        {editing?.quote.lines.map((line, index) => <p key={index}>{line.quantity} × {line.name}</p>)}
      </section> : <section>
        <div className={styles.row}>
          <input type="search" aria-label="Cerca prodotto" placeholder="Cerca prodotto" value={query} onChange={event => setQuery(event.target.value)} />
          <select aria-label="Categoria" value={section} onChange={event => setSection(event.target.value)}>
            <option value="">Tutti</option>{sections.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </div>
        <div className={styles.products}>{products.map(product =>
          <button key={product.id} type="button" disabled={!product.available || product.soldOut} onClick={() => {
            setLines(existing => [...existing, newLine(product)]);
          }}><strong>{product.name}</strong><span>{money(product.priceCents)}</span></button>)}</div>
      </section>}
      <section>
        {!editing && <><div className={styles.row}>{(Object.keys(channels) as Array<keyof typeof channels>).map(value =>
          <button type="button" key={value} aria-pressed={channel === value} onClick={() => setChannel(value)}>{channels[value]}</button>)}
        </div>
        <div className={styles.row}>
          <label>Telefono<input type="tel" autoComplete="off" maxLength={100} value={phone} onChange={e => changePhone(e.target.value)} onBlur={() => void lookup()} /></label>
          <label>Nome<input autoComplete="off" maxLength={200} value={name} onChange={e => setName(e.target.value)} /></label>
        </div></>}
        <div className={styles.row}>
          {contactError && <p role="alert">{contactError}</p>}
          {(["pickup", "delivery"] as const).map(value => <button key={value} disabled={!!editing} type="button" aria-pressed={mode === value}
            onClick={() => { setMode(value); if (value === "pickup") setDeliveryInstructions(""); setSlotId(""); }}>{value === "pickup" ? "Ritiro" : "Consegna"}</button>)}
          {surface === "orders" && <select aria-label="Data" value={day ?? ""} onChange={event => { setSelectedDate(event.target.value); setSlotId(""); }}>
            {dates.map(value => <option key={value} value={value}>{value.split("-").reverse().join("/")}</option>)}
          </select>}
          <select aria-label="Orario" value={selected?.id ?? ""} onChange={event => { setSlotId(event.target.value); setError(""); }}>
            <option value="">{windows.length ? "Orario" : "Nessuna fascia disponibile"}</option>
            {windows.map(slot => <option key={slot.id} value={slot.id}>{hour.format(Date.parse(slot.startsAt))}
              {slot.endsAt && " – " + hour.format(Date.parse(slot.endsAt))}</option>)}
          </select>
        </div>
        {!group && mode === "delivery" && <div>
          {contact?.addresses.map((saved, index) => <button type="button" key={index}
            aria-pressed={savedAddress && saved.text === address?.text} onClick={() => {
              setAddress(saved); setSavedAddress(true); setSuggestions([]); setAddressQuery(saved.text); setAddressError("");
            }}>{saved.text}</button>)}
          <label>Indirizzo di consegna<input autoComplete="off" value={addressQuery} maxLength={200} onChange={event => {
            setSavedAddress(false); setAddress(undefined); setAddressQuery(event.target.value); setSuggestions([]); setAddressError("");
          }} /></label>
          {addressError && <p role="alert">{addressError}</p>}
          {suggestions.map((item, index) => <button type="button" key={index} onClick={() => {
            setAddressQuery(item.text); setSuggestions([]);
            if (item.kind === "address") setAddress({ text: item.text, latitude: item.latitude, longitude: item.longitude, ...(item.coordinatesAt ? { coordinatesAt: item.coordinatesAt } : {}) });
          }}>{item.text}</button>)}
        </div>}
        {!group && lines.map((line, index) => {
          const product = store.products.find(item => item.id === line.productId);
          const remove = () => setLines(old => old.filter((_, i) => i !== index));
          return product ? <ComposerLine key={index} line={line} product={product} store={store} remove={remove}
            price={quote?.lines[index]?.unitCents} update={next => setLines(old => old.map((item, i) => i === index ? next : item))} />
            : <button key={index} onClick={remove} type="button">Rimuovi</button>;
        })}
        <OrderNoteLabel>Note ordine<OrderNoteInput value={notes} onChange={event => setNotes(event.target.value)} /></OrderNoteLabel>
        {mode === "delivery" && <OrderNoteLabel>Istruzioni per la consegna<OrderNoteInput maxLength={500} value={deliveryInstructions} onChange={event => setDeliveryInstructions(event.target.value)} /></OrderNoteLabel>}
        {!editing && (canCollectExternally || external) && <label><input type="checkbox" checked={external} onChange={event => setExternal(event.target.checked)} /> Pagamento elettronico esterno</label>}
      </section>
    </fieldset>
    <footer className={styles.row}>
      {(error || current?.error) && <p role="alert">{error || current?.error}</p>}
      {current?.error && !uncertain && <button type="button" onClick={() => setLines([...lines])}>Riprova</button>}
      {warning && !uncertain && <div role="alert" className={styles.warning}>
        {warning.kitchen && <div><strong>Capacità della cucina superata.</strong> Posti forno richiesti: {warning.ovenUnits}.</div>}
        {warning.riders && <div><strong>Rider impegnati.</strong> {warning.delayMinutes === undefined
          ? "Possibile ritardo nella consegna." : "Possibile ritardo nella consegna di " + warning.delayMinutes + " min."}</div>}
        {warning.alternativeAt && <div>Prima alternativa disponibile: {new Intl.DateTimeFormat("it-IT", {
          timeZone, day: "numeric", month: "long", hour: "2-digit", minute: "2-digit"
        }).format(Date.parse(warning.alternativeAt))}</div>}
      </div>}
      {editing && quote && !uncertain && <>
        {started && <div role="alert" className={styles.warning}>
          <strong>Preparazione già iniziata.</strong> {impact?.started.join(", ")}
        </div>}
        {!!impact?.differenceCents && <strong>Differenza {money(impact.differenceCents)}</strong>}
        {impact?.settlementRequired && <label>
          <input type="checkbox" disabled={pending} checked={settled === quote}
            onChange={event => setSettled(event.target.checked ? quote : undefined)} />
          {impact.differenceCents > 0 ? "Differenza incassata" : "Differenza restituita"} · {money(Math.abs(impact.differenceCents))}
        </label>}
      </>}
      {quote && <strong>Totale {money(quote.totalCents)}</strong>}
      {acknowledged && !uncertain && <button type="button" disabled={pending} onClick={() => setAcknowledging(undefined)}>Annulla</button>}
      <button key={acknowledged ? "override" : "ordinary"} type="button" disabled={disabled || finding || pending || (!uncertain && (external && !canCollectExternally || !quote || missingSettlement || (!!editing && !dirty)))}
        className={styles.confirm} onClick={() => void submit()}>{uncertain ? "Riprova" : acknowledged ? "Conferma comunque" : "Conferma ordine"}</button>
    </footer>
  </dialog>;
}