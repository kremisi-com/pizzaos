"use client";

import type { CustomerContactApi } from "@pizzaos/domain";
import { useCallback, useEffect, useRef, useState } from "react";

/** Load per-account contacts without replacing an edit made while the read was pending. */
export function useCustomerContact(api: CustomerContactApi | undefined, actorId: string | undefined) {
  const [value, setValue] = useState({ actorId, phone: "" });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const edited = useRef(false);
  const identity = useRef(actorId);
  const baseline = useRef("");
  const uncertain = useRef<{ expected: string; value: string } | null>(null);
  useEffect(() => {
    let active = true;
    identity.current = actorId; edited.current = false; baseline.current = ""; uncertain.current = null;
    setValue({ actorId, phone: "" }); setError(""); setLoading(Boolean(api && actorId));
    if (api && actorId) void api.get().then(contact => {
      if (active) { baseline.current = contact.phone; if (!edited.current) setValue({ actorId, phone: contact.phone }); }
    }).catch(() => {
      if (active) setError("Telefono salvato non disponibile. Ricarica la pagina per riprovare.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [api, actorId]);
  const setPhone = useCallback((phone: string) => {
    edited.current = true; setValue({ actorId, phone }); setError("");
  }, [actorId]);
  const phone = value.actorId === actorId ? value.phone : "";
  async function save() {
    if (!api || !actorId) return;
    const expected = actorId;
    try {
      if (uncertain.current) {
        const original = uncertain.current; const current = await api.get();
        if (identity.current !== expected) return;
        if (current.phone !== original.value && current.phone !== original.expected) throw new Error("Il telefono è cambiato da un’altra sessione. Ricarica la pagina per verificarlo.");
        baseline.current = current.phone; uncertain.current = null;
      }
      if (phone.trim() === baseline.current) return;
      const input = { expected: baseline.current, value: phone.trim() };
      try { const saved = await api.save({ phone: input.value }, input.expected); if (identity.current === expected) baseline.current = saved.phone; }
      catch (failure) { if (identity.current === expected) uncertain.current = input; throw failure; }
    }
    catch {
      const message = "Non è stato possibile salvare il telefono. Riprova.";
      if (identity.current === expected) setError(message);
      throw new Error(message);
    }
  }
  return { phone, setPhone, save, error, loading };
}
