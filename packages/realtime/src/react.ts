"use client";

import { useEffect, useRef } from "react";
import { createUpdatesController, type UpdatesControllerOptions } from "./controller";
import { connectNeonUpdates } from "./neon";

interface UseUpdatesOptions extends Omit<UpdatesControllerOptions, "connect"> {
  connect?: UpdatesControllerOptions["connect"];
  enabled?: boolean;
  onRefresh?: () => void;
}

export function useUpdates({ authorize, connect = connectNeonUpdates, enabled = true, ...callbacks }: UseUpdatesOptions) {
  const current = useRef(callbacks);
  current.current = callbacks;
  useEffect(() => {
    if (!enabled) return;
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
  }, [authorize, connect, enabled]);
}
