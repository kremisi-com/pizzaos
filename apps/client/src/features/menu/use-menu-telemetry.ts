import {
  menuTelemetryEventLimit, menuTelemetryLayout, menuTelemetryLayoutRevision,
  type IndividualStore, type MenuTelemetryApi, type MenuTelemetryCell, type MenuTelemetryEvent,
} from "@pizzaos/domain";
import { useEffect, useMemo, useRef } from "react";

export function menuTelemetryCellKey({ sectionId, productId, position }: MenuTelemetryCell) {
  return JSON.stringify([sectionId, productId, position]);
}

export function useMenuTelemetry(api: MenuTelemetryApi | undefined, store: IndividualStore) {
  const root = useRef<HTMLDivElement>(null);
  const layout = useMemo(() => api ? menuTelemetryLayout(store) : null, [api, store]);
  const active = useRef<{ storeId: string; key: string; record: (event: MenuTelemetryEvent) => void } | undefined>(undefined);
  const impressions = useRef<{ storeId: string; key: string; seen: Set<string> } | undefined>(undefined);
  const storeId = store.id;

  useEffect(() => {
    const menu = root.current;
    if (!api || !layout || !menu || !globalThis.crypto?.subtle) return;
    const { menuId, key: layoutKey } = layout;
    const send = (revision: string, events: MenuTelemetryEvent[]) => api.send(storeId, { menuId, layoutRevision: revision, events });
    if (impressions.current?.key !== layout.key || impressions.current.storeId !== storeId) {
      impressions.current = { storeId, key: layout.key, seen: new Set<string>() };
    }
    const seen = impressions.current.seen;
    const cells = new Map(layout.cells.map(item => [menuTelemetryCellKey(item), item]));
    const targets = menu.querySelectorAll<HTMLElement>("[data-menu-telemetry-cell]");
    const pending: MenuTelemetryEvent[] = [];
    let timer: ReturnType<typeof setTimeout> | undefined;
    let inFlight = false;
    let closed = false;
    let layoutRevision: Promise<string> | undefined;

    function flush() {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      if (inFlight || pending.length === 0) return;
      const events = pending.splice(0);
      inFlight = true;
      layoutRevision ??= menuTelemetryLayoutRevision(layoutKey);
      void layoutRevision.then(revision => send(revision, events))
        .catch(() => undefined)
        .finally(() => {
          inFlight = false;
          if (!closed && pending.length > 0) timer = setTimeout(flush, 1500);
        });
    }

    function record(event: MenuTelemetryEvent): boolean {
      if (closed || document.visibilityState === "hidden" || pending.length >= menuTelemetryEventLimit
        || !cells.has(menuTelemetryCellKey(event))) return false;
      pending.push(event);
      if (!inFlight && pending.length === menuTelemetryEventLimit) flush();
      else if (!inFlight && timer === undefined) timer = setTimeout(flush, 1500);
      return true;
    }
    active.current = { storeId, key: layout.key, record };
    const observer = typeof IntersectionObserver === "undefined" ? undefined : new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting || entry.intersectionRatio < 0.5) continue;
        const key = entry.target.getAttribute("data-menu-telemetry-cell");
        const item = key && cells.get(key);
        if (key && item && !seen.has(key) && record({ ...item, kind: "impression" })) seen.add(key);
      }
    }, { threshold: 0.5 });
    function updateVisibility() {
      observer?.disconnect();
      if (document.visibilityState === "hidden") flush();
      else targets.forEach(target => observer?.observe(target));
    }
    updateVisibility();
    document.addEventListener("visibilitychange", updateVisibility);
    window.addEventListener("pagehide", flush);
    return () => {
      active.current = undefined;
      observer?.disconnect();
      document.removeEventListener("visibilitychange", updateVisibility);
      window.removeEventListener("pagehide", flush);
      flush();
      closed = true;
    };
  }, [api, layout, storeId]);

  return {
    root,
    enabled: Boolean(layout),
    click(cell: MenuTelemetryCell) {
      const current = active.current;
      if (current?.storeId === storeId && current.key === layout?.key) current.record({ ...cell, kind: "click" });
    },
  };
}
