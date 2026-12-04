# Contratti pubblici

Nuovi tipi esportati da @pizzaos/domain in marketing-automations.ts:

```ts
interface CustomerMarketingAutomationConfiguration {
 inactivityEnabled: boolean; inactivityDays: 30 | 60 | 90;
 inactivityCouponId: string | null; inactivityTitle: string; inactivityBody: string;
 inactivityValidityDays: number; inactivitySendTime: string;
 reviewCouponEnabled: boolean; reviewCouponId: string | null;
 reviewValidityDays: number; reviewSendTime: string; birthdaySendTime: string;
}
type CustomerMarketingAutomationMutation = {
 [K in keyof CustomerMarketingAutomationConfiguration]?: {
  expected: CustomerMarketingAutomationConfiguration[K]; value: CustomerMarketingAutomationConfiguration[K];
 }
};
interface CustomerMarketingAutomationDelivery {
 id: string; customerId: string; type: 'inactivity' | 'review' | 'birthday';
 scheduledAt: string; status: 'pending' | 'sent' | 'skipped' | 'failed' | 'uncertain'; reason: string | null;
}
// Metodi obbligatori aggiunti a CustomerMarketingApi e CustomerEngagementService:
automation(storeId: string): Promise<CustomerMarketingAutomationConfiguration>;
saveAutomation(storeId: string, input: CustomerMarketingAutomationMutation): Promise<CustomerMarketingAutomationConfiguration>;
automationDeliveries(storeId: string): Promise<CustomerMarketingAutomationDelivery[]>;
// Nel servizio backend i tre metodi prendono actor come primo argomento.
// Metodi backend per worker:
runInactivity(storeId: string): Promise<void>;
nextInactivityRun(storeId: string): Promise<string>;
```

GET/PATCH /v1/pilot/stores/:id/marketing-automations; GET /v1/pilot/stores/:id/marketing-automations/deliveries. Letture e scritture solo operatore autorizzato sede; errori unauthorized/forbidden/not_found/invalid_input/revision_conflict esistenti.

Configurazione completa sempre restituita: default disattivata, 30, 14/14, 10:00 per tutti, coupon null e testi vuoti. Omissione conserva; null svuota coupon se disattivato. Conflitto su un campo rifiuta tutti; retry già applicato idempotente. Validazione HH:mm 00:00..23:59, durate safe integer positive.

CustomerCouponGateway aggiunge assignAutomatic(input) -> Promise<CustomerCoupon | null>, idempotente per requestId cliente/sede. Input: storeId,couponId,customerId,requestId,validityDays e opzionale expectedLastCompletedOrderId per inattività. Null solo modello non valido; ultimo completamento superato rifiuta con revision_conflict; retry con beneficio esistente restituisce quello immutato. Nessun ruolo operatore fittizio: trusted entry server-only. Deve proteggere consenso ammissione nel relativo modulo.

Il gateway server-only espone inoltre `lastCompleted(storeId): Promise<{ customerId: string; orderId: string; completedAt: string }[]>`, con l'ultimo completamento autorevole per cliente. `assignAutomatic` accetta anche `channel?: "email" | "push"` per ricontrollare il consenso nel commit canonico. Le capability sono opzionali soltanto negli adapter che non eseguono automazioni; il runtime operativo le implementa entrambe. La cronologia deriva dagli ordini completati e dal journal del completamento; un record storico privo di timestamp di completamento verificabile non è retrodatato dalla creazione.

Le assegnazioni senza risposta rimangono in una fase distinta dall'invio provider. Dopo una lease di 60 secondi il worker recupera tramite lo stesso requestId il beneficio eventualmente già committato, al prossimo orario utile. Non invoca reconcile del provider prima dell'ammissione del tentativo di invio; quest'ultima ricontrolla ancora il consenso. Il registro conserva l'esito incerto senza dichiarare successo.

Per test del calendario esportare nextMarketingAt(instant: string,timeZone: string,time: string,nextDay?: boolean): string e marketingLocalDate(instant: string,timeZone:string): string dall'entry customer-engagement. nextDay=true sempre prossimo giorno locale; false primo orario >= instant (secondi inclusi); orario inesistente DST usa primo istante locale valido successivo, ambiguo prima occorrenza. API pubbliche backend esistenti restano utilizzabili.
