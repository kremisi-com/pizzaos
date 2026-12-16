"use client";

import { formatOrderWindow } from "@pizzaos/domain";
import type { IndividualStore } from "@pizzaos/domain";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import styles from "./order-slot-select.module.css";

function UnavailableSlots() {
  return <>
    <svg className={styles.alertIcon} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M10.3 3.9 1.8 18.1A2 2 0 0 0 3.5 21h17a2 2 0 0 0 1.7-2.9L13.7 3.9a2 2 0 0 0-3.4 0Z" />
      <path d="M12 9v4m0 4h.01" />
    </svg>
    <span>Non ci sono fasce disponibili. Aggiorna la disponibilità prima di confermare.</span>
  </>;
}

export function OrderSlotSelect({ service,store, advice, value, flexibleSlotId, onChange, onFocus, detailed = false }: {
  store: IndividualStore | null;
  service?: "pickup" | "delivery";
  advice?: import("@pizzaos/domain").IndividualQuote["planningAdvice"];
  value: string | null;
  flexibleSlotId?: string;
  onChange: (value: string | null, flexibleSlotId?: string) => void;
  onFocus?: () => void;
  detailed?: boolean;
}) {
  const id = useId();
  const [clock, setClock] = useState(Date.now);
  const [chosenDay, setChosenDay] = useState<string>();
  const [calendarOpen, setCalendarOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const hints = advice;
  const projected = store?.plannedWindows;
  const source = (projected && flexibleSlotId !== undefined ? projected.flexible : store?.slots ?? []).filter(slot=>!slot.service || slot.service===service);
  const allowed = hints && new Set(hints.available);
  const slots = allowed ? source.map(slot=>allowed.has(slot.id)?slot:{...slot,capacity:0}) : source;
  useEffect(() => {
    if (!store) return;
    const now = Date.now();
    const nextClosing = Math.min(...store.slots.map(slot => Date.parse(store.plannedWindows ? slot.startsAt : slot.endsAt ?? slot.startsAt)).filter(end => end > now));
    if (!Number.isFinite(nextClosing)) return;
    // Browsers and Node clamp overflowing delays to 1ms; distant windows must not spin.
    const timer = setTimeout(() => setClock(Date.now()), Math.min(nextClosing - now + 1, 2_147_483_647));
    return () => clearTimeout(timer);
  }, [store, clock]);

  useEffect(() => {
    if (!calendarOpen) return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (dialog.showModal) dialog.showModal();
    else dialog.setAttribute("open", "");
    dialog.querySelector<HTMLButtonElement>("button")?.focus();
    const trigger = triggerRef.current;
    return () => {
      if (dialog.open && dialog.close) dialog.close();
      trigger?.focus();
    };
  }, [calendarOpen]);

  const upcoming = slots.filter(slot => Date.parse(projected ? slot.startsAt : slot.endsAt ?? slot.startsAt) > Math.max(clock, Date.now()));
  const acceptingOrders = Boolean(store?.acceptingOrders);
  const firstAvailable = upcoming.filter(slot => slot.capacity > 0).sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))[0];
  const option = (slot: (typeof upcoming)[number]) => <option key={slot.id} value={slot.id} disabled={!acceptingOrders || slot.capacity === 0}>
    {formatOrderWindow(slot.startsAt, slot.endsAt, slot.timeZone ?? (slot.endsAt ? store?.timeZone : undefined))}{slot.capacity === 0 ? " · Al completo" : ""}
  </option>;
  if (!detailed) return <label>Quando?<select aria-label="Quando?" value={value ?? ""} onFocus={onFocus}
    onChange={event => onChange(event.target.value || null)}>
    <option value="" disabled={!acceptingOrders || !upcoming.some(slot => slot.capacity > 0)}>Appena possibile</option>
    {value && !upcoming.some(slot => slot.id === value) && <option value={value} disabled>Fascia non più disponibile</option>}
    {upcoming.map(option)}
  </select></label>;

  const timeZone = store?.timeZone ?? "Europe/Rome";
  const dayKey = (instant: string | number) => new Intl.DateTimeFormat("sv-SE", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(instant));
  const today = dayKey(Math.max(clock, Date.now()));
  const tomorrow = new Date(Date.parse(`${today}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const groups = new Map<string, typeof upcoming>();
  for (const slot of [...upcoming].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))) {
    const day = dayKey(slot.startsAt);
    groups.set(day, [...(groups.get(day) ?? []), slot]);
  }
  const selectedSlot = upcoming.find(slot => slot.id === value);
  const selectedDay = selectedSlot ? dayKey(selectedSlot.startsAt) : chosenDay && groups.has(chosenDay) ? chosenDay : groups.has(today) ? today : groups.keys().next().value;
  const dayLabel = (day: string) => {
    const slot = groups.get(day)?.[0];
    if (!slot) return "";
    const date = new Date(slot.startsAt);
    const short = new Intl.DateTimeFormat("it-IT", { timeZone, day: "numeric", month: "long" }).format(date);
    if (day === today) return `Oggi, ${short}`;
    if (day === tomorrow) return `Domani, ${short}`;
    const full = new Intl.DateTimeFormat("it-IT", { timeZone, weekday: "long", day: "numeric", month: "long" }).format(date);
    return full.charAt(0).toUpperCase() + full.slice(1);
  };
  const mode = flexibleSlotId !== undefined ? "flexible" : value === null ? "asap" : "scheduled";
  const asapAvailable = projected && mode === "flexible"
    ? store.slots.some(slot => slot.capacity > 0 && Date.parse(slot.startsAt) > Math.max(clock, Date.now())
      && (!allowed || allowed.has(slot.id)))
    : Boolean(firstAvailable);
  const daySlots = selectedDay ? groups.get(selectedDay) ?? [] : [];
  const choices: { first: (typeof upcoming)[number]; second?: (typeof upcoming)[number] }[] = [];
  if (mode === "flexible" && projected) {
    for (const first of daySlots) choices.push({ first, second: first });
  } else if (mode === "flexible") {
    for (let index = 0; index < daySlots.length - 1; index++) {
      const first = daySlots[index]!;
      const second = daySlots[index + 1]!;
      if (first.endsAt && second.endsAt && Date.parse(first.endsAt) > Date.parse(first.startsAt)
        && Date.parse(second.endsAt) > Date.parse(second.startsAt) && Date.parse(first.endsAt) === Date.parse(second.startsAt)) {
        choices.push({ first, second });
        index++;
      }
    }
  } else for (const first of daySlots) choices.push({ first });
  const timeLabel = (instant: string) => new Intl.DateTimeFormat("it-IT", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(instant));
  return <div className={styles.root}>
    <label className={styles.mode}>Quando?<select aria-label="Quando?" value={mode} onFocus={onFocus} aria-describedby={store && mode === "asap" ? `${id}-preview` : undefined}
      onChange={event => {
        if (event.target.value === "asap") onChange(null);
        else if (event.target.value === "flexible") onChange("", "");
        else onChange("");
      }}>
      <option value="asap" disabled={!acceptingOrders || !asapAvailable}>Appena possibile</option>
      <option value="scheduled">Scegli orario</option>
      {(!projected || projected.flexible.length>0) && <option value="flexible">Orario flessibile{(projected?.discount ?? 3) > 0 ? ` - ${projected?.discount ?? 3}% sconto` : ""}</option>}
    </select></label>
    {store && (mode === "asap" ? <p id={`${id}-preview`} className={acceptingOrders && firstAvailable ? styles.preview : `${styles.preview} ${styles.error}`}>
    {acceptingOrders && firstAvailable ? <>Prima fascia disponibile: {formatOrderWindow(firstAvailable.startsAt, firstAvailable.endsAt, firstAvailable.timeZone ?? store?.timeZone ?? "Europe/Rome")}. L&apos;orario sarà confermato prima dell&apos;invio dell&apos;ordine.</>
      : <UnavailableSlots />}
    </p> : <>
      <div className={styles.dateRow}>
        {selectedDay && <strong>{dayLabel(selectedDay)}</strong>}
        <button ref={triggerRef} type="button" className={styles.changeDate} onClick={() => setCalendarOpen(true)} disabled={!groups.size}>Cambia data</button>
      </div>
      <div className={`${styles.slots} ${mode === "flexible" ? styles.flexible : ""}`} role="radiogroup" aria-label="Fasce orarie">
        {choices.map(({ first, second }) => {
          const checked = value === first.id && (second ? flexibleSlotId === second.id : flexibleSlotId === undefined);
          const full = second ? first.capacity === 0 && second.capacity === 0 : first.capacity === 0;
          const disabled = !acceptingOrders || full;
          const end = second?.endsAt ?? second?.startsAt ?? first.endsAt;
          const label = `${timeLabel(first.startsAt)}${end ? `–${timeLabel(end)}` : ""}`;
          return <label key={first.id} className={styles.slot}>
            <input type="radio" name={`${id}-slot`} value={first.id} checked={checked} disabled={disabled} onFocus={onFocus}
              onChange={() => second ? onChange(first.id, second.id) : onChange(first.id)} />
            <span className={styles.check} aria-hidden="true">✓</span>
            <span>{label}{full ? <small>Al completo</small> : hints?.suggested.includes(first.id) ? <small>Consigliata</small> : null}</span>
          </label>;
        })}
      </div>
      {!choices.length && <p className={`${styles.preview} ${styles.error}`}><UnavailableSlots /></p>}
    </>)}
    {calendarOpen && createPortal(<dialog ref={dialogRef} className={styles.sheet} aria-labelledby={`${id}-calendar-title`} aria-modal="true"
      onCancel={event => { event.preventDefault(); setCalendarOpen(false); }} onClose={() => setCalendarOpen(false)}
      onClick={event => { if (event.target === event.currentTarget) setCalendarOpen(false); }}
      onKeyDown={event => {
        if (event.key === "Escape") { event.preventDefault(); setCalendarOpen(false); }
        if (event.key !== "Tab") return;
        const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)");
        const first = buttons[0];
        const last = buttons[buttons.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }}>
      <div className={styles.sheetContent}>
        <div className={styles.handle} aria-hidden="true" />
        <header className={styles.sheetHeader}><h2 id={`${id}-calendar-title`}>Cambia data</h2><button type="button" aria-label="Chiudi" onClick={() => setCalendarOpen(false)}>×</button></header>
        <div className={styles.days}>
          {[...groups.keys()].map(day => <button key={day} type="button" aria-pressed={day === selectedDay} onClick={() => {
            if (day !== selectedDay) {
              setChosenDay(day);
              if (mode === "flexible") onChange("", "");
              else onChange("");
            }
            setCalendarOpen(false);
          }}><span>{dayLabel(day)}</span><span className={styles.dayIndicator} aria-hidden="true" /></button>)}
        </div>
      </div>
    </dialog>, document.body)}
  </div>;
}
