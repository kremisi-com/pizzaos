"use client";

import type { OperationalBoard } from "@pizzaos/domain";
import { useCallback, useEffect, useRef, useState } from "react";

function chime(context: AudioContext, start: number) {
  const tone = context.createOscillator();
  const volume = context.createGain();
  tone.connect(volume);
  volume.connect(context.destination);
  for (const [offset, frequency] of [[0, 660], [0.16, 880]]) {
    const time = start + offset;
    tone.frequency.setValueAtTime(frequency, time);
    volume.gain.setValueAtTime(0, time);
    volume.gain.linearRampToValueAtTime(0.24, time + 0.01);
    volume.gain.linearRampToValueAtTime(0, time + 0.15);
  }
  tone.start(start);
  tone.stop(start + 0.32);
}

export function OrderAudio({ storeId, orders }: { storeId: string; orders: OperationalBoard["orders"] }) {
  const key = (process.env.NEXT_PUBLIC_PIZZAOS_PRODUCTION === "1" ? "production." : "") + `pizzaos:admin:order-audio:v1:${storeId}`;
  const [active, setActive] = useState(false);
  const audio = useRef<AudioContext | null>(null);
  const next = useRef(0);
  const seen = useRef<Set<string> | null>(null);

  const close = useCallback(() => {
    const context = audio.current;
    audio.current = null;
    next.current = 0;
    if (context) {
      context.onstatechange = null;
      void context.close().catch(() => {});
    }
  }, []);

  const enable = useCallback(() => {
    try {
      const context = audio.current ?? new AudioContext();
      audio.current = context;
      const sync = () => {
        if (audio.current === context) setActive(context.state === "running");
      };
      context.onstatechange = sync;
      sync();
      if (context.state !== "running") void context.resume().then(sync, sync);
    } catch {
      close();
      setActive(false);
    }
  }, [close]);

  useEffect(() => {
    try {
      if (localStorage.getItem(key) === "muted") return close;
    } catch { /* Storage is optional. */ }
    enable();
    return close;
  }, [close, enable, key]);

  useEffect(() => {
    const initial = seen.current === null;
    const ids = seen.current ??= new Set<string>();
    for (const { order } of orders) {
      if (ids.has(order.id)) continue;
      ids.add(order.id);
      const context = audio.current;
      if (initial || context?.state !== "running") continue;
      try {
        const start = Math.max(context.currentTime, next.current);
        chime(context, start);
        next.current = start + 0.45;
      } catch {
        close();
        setActive(false);
      }
    }
  }, [close, orders]);

  function toggle() {
    if (active) {
      close();
      setActive(false);
    } else enable();
    try {
      if (active) localStorage.setItem(key, "muted");
      else localStorage.removeItem(key);
    } catch { /* Keep the choice in memory for this view. */ }
  }

  return <button type="button" onClick={toggle}>
    <span aria-hidden="true">{active ? "🔊" : "🔇"}</span>
    {active ? "Disattiva audio" : "Attiva audio"}
  </button>;
}
