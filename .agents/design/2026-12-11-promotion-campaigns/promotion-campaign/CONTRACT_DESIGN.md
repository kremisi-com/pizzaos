# Contratto della campagna

```ts
type CustomerCampaignChannel = "email" | "push";
interface CampaignPromotionFields {
  promotionId?: string | null;
  channels?: CustomerCampaignChannel[];
}
```

Le campagne storiche senza canali selezionati usano email e push. In una campagna collegata i canali devono essere selezionati esplicitamente ed essere distinti e supportati. ID promozione nullo indica nessun collegamento; la revisione e la chiave stabile della bozza e della conferma conservano le precondizioni. La risorsa linkata deve essere pubblica nella stessa sede e attiva all'orario di invio. La conferma memorizza la destinazione approvata. Il claim conserva al massimo un invio accettato o da riconciliare per cliente. Cambi di sede/invalidation e risposte tardive non sostituiscono la bozza dell'editor. La chiave idempotente del provider e l'esito persistente precedono ogni recupero.
