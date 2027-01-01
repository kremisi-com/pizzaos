function errorCode(error: unknown): string {
  return error && typeof error === "object" && "code" in error ? String(error.code) : "";
}

export function errorText(error: unknown): string {
  const code = errorCode(error);
  const messages: Record<string, string> = {
    price_changed: "Il totale è cambiato. Controlla il riepilogo e conferma di nuovo.",
    customization_changed: "Una personalizzazione è cambiata. Modifica il prodotto evidenziato.",
    product_unavailable: "Alcuni prodotti non sono disponibili. Correggi il carrello.",
    inventory_changed: "Alcuni prodotti superano la disponibilità. Correggi le quantità indicate.",
    slot_unavailable: "La fascia non è più disponibile. Scegline un'altra.",
    outside_delivery_area: "L'indirizzo è fuori dalla zona di consegna. Puoi scegliere il ritiro.",
    minimum_not_met: "Non hai raggiunto il minimo per questa zona di consegna.",
    payment_unresolved: "Un pagamento è ancora in verifica. Recupera il tentativo esistente senza pagare di nuovo.",
    online_payment_required: "Per questo ordine è richiesto il pagamento online.",
    unauthorized: "Accedi per continuare con l'ordine.", forbidden: "Non puoi accedere a questo ordine.",
    invalid_input: "Controlla i dati dell'ordine.",
    service_unavailable: "Il servizio non è disponibile. Mantieni il tentativo esistente e riprova il recupero.",
    idempotency_conflict: "Il tentativo è già associato a un altro riepilogo. Recupera prima lo stato dell'ordine.",
    coupon_unavailable: "Coupon non applicabile. Controlla codice, validità, prodotti e spesa minima.",
    coupon_limit_reached: "Gli utilizzi del coupon sono terminati o impegnati. Rimuovilo.",
    loyalty_insufficient: "I punti disponibili non bastano per il premio. Togli il riscatto.",
    loyalty_unavailable: "Il premio non è applicabile a questo carrello. Togli il riscatto."
  };
  return messages[code] ?? "Non è stato possibile completare l'operazione. Riprova senza inviare un nuovo ordine.";
}

export function quoteFailure(failure: unknown, checkout: boolean) {
  const code = errorCode(failure);
  const message = checkout && ["service_unavailable", "internal_error", ""].includes(code)
    ? "Non è stato possibile verificare il totale. Riprova tra poco." : errorText(failure);
  return {
    message,
    couponError: ["coupon_unavailable", "coupon_limit_reached"].includes(code) ? message : "",
    outsideDeliveryArea: code === "outside_delivery_area"
  };
}
