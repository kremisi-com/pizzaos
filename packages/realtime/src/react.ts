"use client";

import { useEffect, useRef } from "react";
import { createUpdatesController, type UpdatesControllerOptions } from "./controller";
import { connectNeonUpdates } from "./neon";

interface UseUpdatesOptions extends Omit<UpdatesControllerOptions, "connect"> {
  connect?: UpdatesControllerOptions["connect"];
  enabled?: boolean;
  /** Explicit alternative to the provider. Only the supplied read is invalidated. */
  polling?: boolean;
  onPoll?: () => void;
  onRefresh?: () => void;
}

export function useUpdates({ authorize, connect = connectNeonUpdates, enabled = true, polling = false, ...callbacks }: UseUpdatesOptions) {
  const current = useRef(callbacks);
  current.current = callbacks;
  const hasPoll = Boolean(callbacks.onPoll);
  useEffect(() => {
    if (!enabled) return;
    if (polling) {
      current.current.onState?.("live");
      if (!hasPoll) return;
      const refresh = () => {
        if (document.visibilityState === "visible") current.current.onPoll?.();
      };
      const timer = window.setInterval(refresh, 10000);
      window.addEventListener("online", refresh);
      window.addEventListener("focus", refresh);
      document.addEventListener("visibilitychange", refresh);
      return () => {
        window.clearInterval(timer);
        window.removeEventListener("online", refresh);
        window.removeEventListener("focus", refresh);
        document.removeEventListener("visibilitychange", refresh);
      };
    }
    let alive = true;
    let previous = "connecting";
    let connected = false;
    const controller = createUpdatesController({
      authorize, connect,
      onChange: signals => current.current.onChange(signals),
      onState: state => {
        if (!alive) return;
        current.current.onState?.(state);
        if (state === "live" && previous !== "live") {
          if (connected) current.current.onRefresh?.();
          connected = true;
        }
        previous = state;
      },
    });
    const recover = () => {
      if (document.visibilityState === "hidden") return;
      controller.refresh(); current.current.onRefresh?.();
    };
    controller.start();
    window.addEventListener("online", recover);
    window.addEventListener("focus", recover);
    document.addEventListener("visibilitychange", recover);
    return () => {
      alive = false; controller.stop();
      window.removeEventListener("online", recover);
      window.removeEventListener("focus", recover);
      document.removeEventListener("visibilitychange", recover);
    };
  }, [authorize, connect, enabled, polling, hasPoll]);
}
