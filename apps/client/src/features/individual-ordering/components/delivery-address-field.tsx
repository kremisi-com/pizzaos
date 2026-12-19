"use client";

import { DELIVERY_ADDRESS_QUERY_MAX_LENGTH, DELIVERY_ADDRESS_QUERY_MIN_LENGTH } from "@pizzaos/domain";
import type { DeliveryAddressSuggestion, IndividualApi, IndividualDeliveryAddress } from "@pizzaos/domain";
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import styles from "./delivery-address-field.module.css";

type SearchResult = { query: string } & (
  | { status: "ready"; suggestions: DeliveryAddressSuggestion[] }
  | { status: "error" }
);

const locationMessages = {
  idle: "",
  pending: "Cerco l’indirizzo dalla tua posizione…",
  denied: "Permesso per la posizione negato. Puoi inserire l’indirizzo a mano.",
  unavailable: "Posizione non disponibile. Riprova o inserisci l’indirizzo a mano.",
  notFound: "Nessun indirizzo completo trovato. Inserisci via e civico a mano.",
  resolved: "Controlla che via e civico siano corretti.",
};

/** Older drafts can contain a typed address with coordinates still at their default. */
export function hasDeliveryPoint(address: IndividualDeliveryAddress | undefined): boolean {
  return Boolean(address?.text.trim() && Math.abs(address.latitude) <= 90 && Math.abs(address.longitude) <= 180
    && (address.latitude !== 0 || address.longitude !== 0));
}

export function DeliveryAddressField({ storeId, address, search, locate, onChange, disabled }: {
  storeId: string;
  address: IndividualDeliveryAddress | undefined;
  search: IndividualApi["searchDeliveryAddresses"];
  locate?: IndividualApi["locateDeliveryAddress"];
  onChange: (address: IndividualDeliveryAddress | undefined) => void;
  disabled: boolean;
}) {
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const locationRequest = useRef<AbortController | null>(null);
  const latestOnChange = useRef(onChange);
  const [locationStatus, setLocationStatus] = useState<keyof typeof locationMessages>("idle");
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [street, setStreet] = useState("");
  const [active, setActive] = useState(-1);
  const [result, setResult] = useState<SearchResult | null>(null);
  const [retry, setRetry] = useState(0);
  const value = address?.text ?? text;
  const query = value.trim();
  const canSearch = !disabled && !hasDeliveryPoint(address) && query.length >= DELIVERY_ADDRESS_QUERY_MIN_LENGTH
    && query.length <= DELIVERY_ADDRESS_QUERY_MAX_LENGTH && query !== street;
  const currentResult = canSearch && result?.query === query ? result : null;
  const suggestions = open && currentResult?.status === "ready" ? currentResult.suggestions : [];
  const listId = `${id}-suggestions`;
  const activeOption = suggestions[active];

  useLayoutEffect(() => { latestOnChange.current = onChange; }, [onChange]);
  useLayoutEffect(() => {
    if (locationRequest.current?.signal.aborted) {
      locationRequest.current = null;
      setLocationStatus("idle");
    }
    return () => locationRequest.current?.abort();
  }, [storeId, disabled, address?.text, address?.latitude, address?.longitude, locate]);

  useEffect(() => {
    if (!canSearch || !open || !search) return;
    const request = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const suggestions = await search(storeId, query, request.signal);
        if (!request.signal.aborted) setResult({ query, status: "ready", suggestions });
      } catch {
        if (!request.signal.aborted) setResult({ query, status: "error" });
      }
    }, 300);
    return () => { clearTimeout(timer); request.abort(); };
  }, [canSearch, open, query, retry, search, storeId]);

  function close() {
    setOpen(false);
    setActive(-1);
  }

  function cancelLocation() {
    locationRequest.current?.abort();
    locationRequest.current = null;
    setLocationStatus("idle");
  }

  function useDeviceLocation() {
    if (disabled || !locate || locationRequest.current) return;
    const request = new AbortController();
    locationRequest.current = request;
    close();
    setLocationStatus("pending");

    function finish(status: keyof typeof locationMessages) {
      if (request.signal.aborted) return;
      locationRequest.current = null;
      setLocationStatus(status);
    }

    try {
      navigator.geolocation.getCurrentPosition(async ({ coords: { latitude, longitude } }) => {
        if (request.signal.aborted) return;
        try {
          const found = await locate(storeId, { latitude, longitude }, request.signal);
          if (request.signal.aborted) return;
          if (!found || !hasDeliveryPoint(found)) return finish("notFound");
          close();
          setText("");
          setStreet("");
          setResult(null);
          finish("resolved");
          latestOnChange.current(found);
        } catch {
          finish("unavailable");
        }
      }, error => finish(error.code === error.PERMISSION_DENIED ? "denied" : "unavailable"), {
        enableHighAccuracy: true, timeout: 10000,
      });
    } catch {
      finish("unavailable");
    }
  }

  function choose(suggestion: DeliveryAddressSuggestion) {
    cancelLocation();
    close();
    setResult(null);
    if (suggestion.kind === "address") {
      setText("");
      const { text, latitude, longitude, coordinatesAt } = suggestion;
      onChange({ text, latitude, longitude, ...(coordinatesAt ? { coordinatesAt } : {}) });
      return;
    }
    setText(suggestion.text);
    setStreet(suggestion.text);
    if (address) onChange(undefined);
    const input = inputRef.current;
    input?.focus();
    requestAnimationFrame(() => {
      if (input?.value !== suggestion.text) return;
      const comma = suggestion.text.indexOf(",");
      const position = comma === -1 ? suggestion.text.length : comma;
      input.setSelectionRange(position, position);
    });
  }

  function handleKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape" && open) {
      event.preventDefault();
      close();
    } else if (event.key === "Enter" && activeOption) {
      event.preventDefault();
      choose(activeOption);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (!open && canSearch) {
        event.preventDefault();
        setOpen(true);
      } else if (suggestions.length) {
        event.preventDefault();
        const last = suggestions.length - 1;
        const next = event.key === "ArrowDown" ? (active >= last ? 0 : active + 1)
          : (active <= 0 ? last : active - 1);
        setActive(next);
        document.getElementById(`${listId}-${next}`)?.scrollIntoView({ block: "nearest" });
      }
    }
  }

  const unavailable = canSearch && (!search || currentResult?.status === "error");
  return <div className={styles.field}>
    <label htmlFor={id}>Indirizzo completo
      <input id={id} ref={inputRef} value={value} role="combobox" aria-required="true"
        aria-autocomplete="list" aria-expanded={suggestions.length > 0} aria-controls={suggestions.length ? listId : undefined}
        aria-activedescendant={activeOption ? `${listId}-${active}` : undefined} aria-describedby={`${id}-status`}
        autoComplete="off" placeholder="Via, numero civico e comune" maxLength={DELIVERY_ADDRESS_QUERY_MAX_LENGTH} disabled={disabled}
        onFocus={() => setOpen(true)} onBlur={close} onKeyDown={handleKey}
        onChange={event => {
          cancelLocation();
          setText(event.target.value);
          setStreet("");
          setOpen(true);
          setActive(-1);
          if (event.target.value.trim() !== query) setResult(null);
          if (address) onChange(undefined);
        }} />
    </label>
    {suggestions.length > 0 && <ul className={styles.suggestions} id={listId} role="listbox" aria-label="Indirizzi suggeriti">
      {suggestions.map((suggestion, index) => <li key={suggestion.text} id={`${listId}-${index}`}
        role="option" aria-selected={index === active} onPointerDown={event => event.preventDefault()} onClick={() => choose(suggestion)}>
        {suggestion.text}
        {suggestion.kind === "street" && <small>Aggiungi il civico</small>}
      </li>)}
    </ul>}
    {locate && <button className={styles.location} type="button" aria-describedby={`${id}-status`}
      disabled={disabled || locationStatus === "pending"} onClick={useDeviceLocation}>Usa La Mia Posizione</button>}
    <div id={`${id}-status`} className={styles.status} role="status">
      {locationMessages[locationStatus] || <>
        {street && query === street && "Aggiungi il numero civico e scegli l’indirizzo suggerito."}
        {unavailable && "Ricerca indirizzi non disponibile. Puoi riprovare o scegliere il ritiro."}
        {!open && canSearch && !unavailable && "Scegli l’indirizzo suggerito per continuare."}
        {open && canSearch && search && !currentResult && "Cerco gli indirizzi…"}
        {open && currentResult?.status === "ready" && (suggestions.length
          ? `Suggerimenti disponibili: ${suggestions.length}.`
          : "Nessun indirizzo trovato. Controlla via, numero civico e comune.")}
      </>}
    </div>
    {unavailable && search && <button type="button" onClick={() => {
      setResult(null);
      setRetry(count => count + 1);
      inputRef.current?.focus();
      setOpen(true);
    }}>Riprova ricerca</button>}
    {(suggestions.length > 0 || hasDeliveryPoint(address)) && <p className={styles.credit}>
      <span translate="no">Google Maps</span>
    </p>}
  </div>;
}
