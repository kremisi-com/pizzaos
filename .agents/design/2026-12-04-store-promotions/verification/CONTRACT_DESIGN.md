# Contratto pubblico — verification

Fonte dei tipi e firme senza implementazione: `packages/domain/src/store-promotions.ts`; `IndividualLine.promotionActivationId` conserva il solo identificativo, mai prezzo o autorità.

HTTP base /v1/pilot/stores/:id/offers: GET pubblico elenco; GET /admin elenco admin; POST /admin creazione; PATCH /:promotionId/admin bozza; POST /:promotionId/publish e /suspend; PUT /order riordino; GET /:promotionId/context; POST /:promotionId/activate; GET /offer-activations/:activationId/context (sotto stores/:id). Media /offer-images/:imageId; POST /offer-images upload. Generazione /offer-image-generation con API lifecycle menu (draftId=promo, productId=riferimento scelto). Tutti i trasporti nelle app same-origin /api/pilot, no-store.

Unità atomiche: patch campi correlati, pubblicazione snapshot, riordino lista, conferma attivazione e identificativo originale, consumo attivazione con ordine/pagamento, sospensione con pubblicazione menu. Permessi sede/identità verificati al servizio. Conflitto expected o revision restituisce revision_conflict e conserva draft; esito incerto si riconcilia rileggendo prima del retry con precondizioni originali. Dati null/omessi come requisiti; ordine array significativo e ordine chiavi irrilevante. Snapshot e disponibilità distinti. Una lettura browser non è controllo concorrenza.
