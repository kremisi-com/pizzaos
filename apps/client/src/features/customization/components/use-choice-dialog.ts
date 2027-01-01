"use client";

import { useEffect, useRef } from "react";

export function useChoiceDialog() {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const panel = dialog.current;
    const trigger = document.activeElement;
    panel?.showModal();
    panel?.querySelector("button")?.focus({ preventScroll: true });
    return () => {
      panel?.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);

  return dialog;
}
