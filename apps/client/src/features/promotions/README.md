# Coupon e fedeltà live

La feature presenta la selezione commerciale compatta nel checkout individuale e dell'host gruppo, e il wallet della sede nel profilo. Il port pubblico `PromotionsApi` viene iniettato dalla composizione; il vecchio modello loyalty locale demo resta separato. Nessun saldo, sconto o accredito è calcolato o persistito dal browser.

L'entry `index.tsx` esporta `PromotionSelectionPanel`, `PromotionSelectionProps`, `PromotionWalletPanel` e `PromotionSummary`. Il checkout applica codici nell'ordine esplicito e permette la scelta del premio disponibile o la rimozione di quello selezionato; il link al profilo conserva la sede. Il wallet mostra saldo/punti impegnati/disponibili, regole e movimenti. Le revisioni push fornite dalla composizione invalidano la quote se cambiano programma o saldo; gli input coupon in corso restano stabili. Il riepilogo presenta esclusivamente il breakdown server e delivery separata.

Il carrello conserva solo `PromotionSelection`, inclusa la richiesta checkout originale attraverso reload/retry. Un errore economico definitivo precedente all'ordine libera il tentativo browser per correggere i benefici; un esito incerto conserva la richiesta originale. Totale zero verificato server permette conferma esplicita senza Stripe anche se è selezionato il metodo carta. Aggiunte successive usano il delta canonico senza una nuova selezione benefici.

Verifica: test client, lint/typecheck/build e architettura. Browser completo `pnpm exec playwright test --config playwright.promotions-loyalty.config.ts`. Specifica `.agents/design/2026-11-05-promotions-loyalty/`.

Il pannello di selezione espone `onApply` per richiedere la verifica immediata dei codici nel checkout individuale e `couponError` per mostrare il rifiuto canonico sotto il campo, con alert e associazione accessibile. Gli altri consumatori conservano `onChange`.

L'inizializzazione e la prima risposta wallet non cancellano un codice già digitato; un cambio esplicito di selezione o sede riallinea il campo. Contratto: `src/test/promotion-input-initialization.contract.test.tsx`.
