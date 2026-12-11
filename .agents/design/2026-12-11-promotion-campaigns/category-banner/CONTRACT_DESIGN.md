# Contratto del banner

```ts
type PromotionCreation = { requestId: string; duplicateId?: string; kind?: "category" };
type CategoryBannerContent = { kind: "category"; categoryId: string | null; productId: ""; offer: null };
type PromotionDestination = { kind: "category"; categoryId: string } | { kind: "offer" };
interface PromotionDestinationReader {
  destination(storeId: string, promotionId: string): Promise<PromotionDestination>;
}
```

Dalla creazione il tipo resta stabile. La duplicazione mantiene il tipo originale. Le offerte esistenti omettono il discriminante. La bozza categoria espone categoryId nullable con expected/value; omissione preserva. La pubblicazione richiede la revisione della bozza e un ID categoria valido. La destinazione pubblica GET /v1/pilot/stores/:id/offers/:promotionId/destination restituisce not_found per promozioni non pubbliche, scadute, sospese o invalide. Il contesto di configurazione e l'attivazione accettano offerte acquistabili. Il percorso cliente per una campagna pubblica identifica sede e promozione senza credenziali o redirect esterni.
