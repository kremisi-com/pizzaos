"use client";

import { useEffect, useRef, useState } from "react";
import { formatTime, minutesPerDay, timeWindow, type StopDraft } from "./simulation";
import styles from "./rider-path-tester.module.css";

export function TimeslotPicker({ stop, minutes, now, onSelect }: {
  stop: StopDraft;
  minutes: number;
  now: number;
  onSelect: (first: number, last: number) => void;
}) {
  const [initial] = useState(() => {
    const starts = timeWindow(stop, minutes)?.starts ?? now;
    const dayStart = Math.floor(starts / minutesPerDay) * minutesPerDay;
    return Math.max(Math.ceil(dayStart / minutes), Math.floor(starts / minutes)) * minutes;
  });
  const [day, setDay] = useState(() => Math.floor(initial / minutesPerDay));
  const [anchor, setAnchor] = useState<number | null>(null);
  const options = useRef<HTMLDivElement>(null);
  const firstSlot = Math.ceil(day * minutesPerDay / minutes) * minutes;
  const endOfDay = (day + 1) * minutesPerDay;
  const starts = Array.from({ length: Math.ceil((endOfDay - firstSlot) / minutes) }, (_, index) => firstSlot + index * minutes);
  const window = timeWindow(stop, minutes);

  useEffect(() => {
    const list = options.current;
    if (!list) return;
    const startingItem = list.querySelector<HTMLButtonElement>(`[data-slot="${initial}"]`);
    list.scrollTop = startingItem ? Math.max(0, startingItem.offsetTop - list.clientHeight / 3) : 0;
  }, [day, initial]);

  return <div className={styles.slotPicker} role="group" aria-label={`Timeslot ordine ${stop.id}`}>
    <div className={styles.slotHeading}>
      <strong>Timeslot</strong>
      <div className={styles.slotDays}>
        <button type="button" onClick={() => setDay(current => current - 1)} disabled={day === 0} aria-label="Giorno precedente">‹</button>
        <span>Giorno {day + 1}</span>
        <button type="button" onClick={() => setDay(current => current + 1)} aria-label="Giorno successivo">›</button>
      </div>
    </div>
    <div className={styles.slotOptions} ref={options}>
      {starts.map(start => (
        <button type="button" className={styles.slotOption} key={start} data-slot={start}
          aria-pressed={window !== null && start >= window.starts && start + minutes <= window.ends}
          onClick={() => {
            onSelect(anchor ?? start, start);
            setAnchor(anchor === null ? start : null);
          }}>
          {formatTime(start)}–{formatTime(start + minutes)}
        </button>
      ))}
    </div>
  </div>;
}
