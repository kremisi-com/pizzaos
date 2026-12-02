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
  useEffect(() => {
    let active = true;
    identity.current = actorId; edited.current = false;
    setValue({ actorId, phone: "" }); setError(""); setLoading(Boolean(api && actorId));
    if (api && actorId) void api.get().then(contact => {
      if (active && !edited.current) setValue({ actorId, phone: contact.phone });
    }).catch(() => {
      if (active) setError("Telefono salvato non disponibile. Puoi inserirlo e riprovare.");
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
    try { await api.save({ phone: phone.trim() }); }
    catch {
      const message = "Non è stato possibile salvare il telefono. Riprova prima di confermare l'ordine.";
      if (identity.current === expected) setError(message);
      throw new Error(message);
    }
  }
  return { phone, setPhone, save, error, loading };
}
