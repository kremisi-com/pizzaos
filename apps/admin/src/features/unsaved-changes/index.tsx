"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, type ReactNode } from "react";

const warning = "Ci sono modifiche non ancora salvate. Vuoi uscire comunque?";
interface NavigationGuard {
  register: (key: symbol, dirty: boolean) => void;
  confirm: () => boolean;
}
const GuardContext = createContext<NavigationGuard | null>(null);

/** One navigation boundary for the operational editors; no drafts are persisted. */
export function UnsavedChangesProvider({ children }: { children: ReactNode }) {
  const pending = useRef(new Set<symbol>());
  const allowUnloadUntil = useRef(0);
  const register = useCallback((key: symbol, dirty: boolean) => {
    if (dirty) pending.current.add(key); else pending.current.delete(key);
  }, []);
  const confirm = useCallback(() => {
    if (!pending.current.size || Date.now() < allowUnloadUntil.current) return true;
    if (!window.confirm(warning)) return false;
    allowUnloadUntil.current = Date.now() + 500;
    return true;
  }, []);
  useEffect(() => {
    const unload = (event: BeforeUnloadEvent) => {
      if (!pending.current.size || Date.now() < allowUnloadUntil.current) return;
      event.preventDefault(); event.returnValue = "";
    };
    const click = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!(anchor instanceof HTMLAnchorElement) || anchor.target === "_blank" || anchor.hasAttribute("download")) return;
      const destination = new URL(anchor.href, location.href);
      if (destination.href === location.href || destination.pathname === location.pathname && destination.search === location.search && destination.hash) return;
      if (!confirm()) { event.preventDefault(); event.stopImmediatePropagation(); }
    };
    let position = typeof history.state?.pizzaosNavigationIndex === "number" ? history.state.pizzaosNavigationIndex : 0;
    const push = history.pushState;
    const replace = history.replaceState;
    replace.call(history, { ...history.state, pizzaosNavigationIndex: position }, "");
    history.pushState = function (data, unused, url) {
      position++;
      push.call(this, { ...data, pizzaosNavigationIndex: position }, unused, url);
    };
    history.replaceState = function (data, unused, url) {
      replace.call(this, { ...data, pizzaosNavigationIndex: position }, unused, url);
    };
    let restoring = false;
    const pop = (event: PopStateEvent) => {
      const destination = event.state?.pizzaosNavigationIndex;
      if (restoring) { restoring = false; return; }
      if (typeof destination !== "number" || destination === position) return;
      if (!confirm()) {
        event.stopImmediatePropagation();
        restoring = true;
        history.go(position - destination);
      } else position = destination;
    };
    window.addEventListener("beforeunload", unload);
    window.addEventListener("popstate", pop, true);
    document.addEventListener("click", click);
    return () => {
      window.removeEventListener("beforeunload", unload);
      window.removeEventListener("popstate", pop, true);
      document.removeEventListener("click", click);
      history.pushState = push; history.replaceState = replace;
    };
  }, [confirm]);
  const value = useMemo(() => ({ register, confirm }), [register, confirm]);
  return <GuardContext.Provider value={value}>{children}</GuardContext.Provider>;
}

export function useUnsavedChanges(dirty: boolean) {
  const guard = useContext(GuardContext);
  const key = useRef(Symbol("editor"));
  useEffect(() => {
    guard?.register(key.current, dirty);
    const editorKey = key.current;
    return () => guard?.register(editorKey, false);
  }, [guard, dirty]);
}

export function useConfirmNavigation() {
  const guard = useContext(GuardContext);
  return guard?.confirm ?? (() => true);
}

/** Discard just the editors in this subtree, keeping the page guard active for siblings. */
export function EditorBoundary({ children }: { children: (confirmDiscard: () => boolean) => ReactNode }) {
  const parent = useContext(GuardContext);
  const pending = useRef(new Set<symbol>());
  const scope = useMemo<NavigationGuard>(() => ({
    register(key, dirty) {
      if (dirty) pending.current.add(key); else pending.current.delete(key);
      parent?.register(key, dirty);
    },
    confirm: () => !pending.current.size || window.confirm(warning)
  }), [parent]);
  return <GuardContext.Provider value={scope}>{children(scope.confirm)}</GuardContext.Provider>;
}
