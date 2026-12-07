"use client";

import { useEffect, useState } from "react";
import type { IndividualStore } from "@pizzaos/domain";
import { RiderPathTester, type SimulationSlot } from "../features/rider-path-tester";
import { resolveActiveStore } from "./active-store";
import { createIndividualApi } from "./api/individual-api";

function calendarSlots(store: IndividualStore, now: Date): SimulationSlot[] {
  const minutesPerDay = 1440;
  const localClock = new Intl.DateTimeFormat("sv-SE", {
    timeZone: store.timeZone ?? "Europe/Rome",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
    hourCycle: "h23"
  });
  const today = Date.parse(`${localClock.format(now).slice(0, 10)}T00:00Z`);
  const localMinute = (iso: string) => {
    const instant = Date.parse(iso);
    if (!Number.isFinite(instant)) return Number.NaN;
    const wallTime = localClock.format(instant).replace(" ", "T");
    return (Date.parse(`${wallTime}Z`) - today) / 60000;
  };
  const datedSlots = store.slots.flatMap(slot => {
    if (!slot.endsAt) return [];
    const starts = localMinute(slot.startsAt);
    const ends = localMinute(slot.endsAt);
    return starts >= 0 && ends > starts ? [{ starts, ends, capacity: slot.capacity }] : [];
  }).sort((a, b) => a.starts - b.starts);
  const schedule = store.orderSchedule;
  if (!schedule) return datedSlots;

  return Array.from({ length: 14 }, (_, day) => {
    const offset = day * minutesPerDay;
    const date = new Date(today + offset * 60000);
    if (store.protectedOrderDates?.includes(date.toISOString().slice(0, 10))) {
      return datedSlots.filter(slot => slot.starts >= offset && slot.starts < offset + minutesPerDay);
    }
    const weekday = date.getUTCDay() || 7;
    const windows = schedule.days.find(item => item.weekday === weekday)?.windows ?? [];
    return windows.map(window => ({
      starts: offset + window.startMinute,
      ends: offset + window.endMinute,
      capacity: window.capacity
    }));
  }).flat();
}

export function RiderPathTesterPageContent() {
  const [calendar, setCalendar] = useState<{ slots: SimulationSlot[]; message?: string } | null>(null);

  useEffect(() => {
    let active = true;
    const api = createIndividualApi();
    void Promise.all([api.session(), api.stores()]).then(([session, stores]) => {
      if (!active) return;
      const available = session.actor ? stores.filter(store => session.superadmin || session.storeIds.includes(store.id)) : [];
      const storeId = resolveActiveStore(available, "");
      const store = available.find(item => item.id === storeId);
      setCalendar(store ? { slots: calendarSlots(store, new Date()) } :
        { slots: [], message: "Nessuna sede disponibile per la simulazione." });
    }).catch(() => {
      if (active) setCalendar({ slots: [], message: "Impossibile caricare le fasce della sede." });
    });
    return () => { active = false; };
  }, []);

  return <RiderPathTester slots={calendar?.slots ?? null} calendarMessage={calendar?.message} />;
}
