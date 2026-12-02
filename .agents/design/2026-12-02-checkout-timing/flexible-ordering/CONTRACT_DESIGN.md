# Contratti pubblici

```ts
interface IndividualCart {
  // campi esistenti invariati
  slotId: string | null;
  /** Seconda finestra della coppia flessibile; prima finestra in slotId. */
  flexibleSlotId?: string;
}
interface IndividualQuote {
  // campi esistenti invariati, slotId è la finestra effettivamente assegnata
  flexibleDiscountCents?: number;
}
```

GroupFulfillment include flexibleSlotId. Onere del servizio validare entrambe le finestre, adiacenza e stessa data nel fuso sede; slotId null con flexibleSlotId è invalid_input. ID inesistenti, coppie discontinue o non disponibili -> slot_unavailable. Campi vuoti sono invalid_input, mai ASAP. Nessun campo importo è accettato come input.

IndividualApi.quote/checkout e GroupOrderingApi.quote/checkout mantengono firme esistenti e restituiscono il preventivo canonico con flexibleDiscountCents, subtotalCents netto e totalCents inclusa consegna. L'importo flessibile è distinto dalle promozioni; PromotionBreakdown.netSubtotalCents e lines restano coerenti col netto finale, discountCents comprende tutti i benefici. La presentazione espone Orario flessibile - 3% sconto e l'importo effettivo nel riepilogo verificato.

Il servizio ordini pubblico createOrderingService supporta lo sconto senza promozioni. Il servizio operativo con promozioni applica lo stesso beneficio dopo coupon/premi. La persistenza JSON esistente conserva i nuovi campi. I rimborsi e i punti utilizzano il netto canonico.
