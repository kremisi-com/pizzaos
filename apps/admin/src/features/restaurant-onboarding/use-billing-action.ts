"use client";

import { useEffect, useRef, useState } from "react";
import { errorMessage } from "./presentation";

export function useBillingAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const mounted = useRef(false);
  const working = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  async function run(action: (active: () => boolean) => Promise<void>) {
    if (!mounted.current || working.current) return;
    working.current = true;
    setBusy(true);
    setError("");
    try { await action(() => mounted.current); }
    catch (failure) { if (mounted.current) setError(errorMessage(failure)); }
    finally {
      working.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  return { busy, error, run };
}
