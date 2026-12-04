# Contratti piani

## Factory server pubbliche per verifica indipendente

Estensioni di recupero: `CustomerPlanInput.requestId?` rende idempotente la prima creazione per attore/sede; stesso token e contenuto diverso -> idempotency_conflict. Durante le modifiche a una bozza l'offerta pubblica precedente resta disponibile fino a publish. `CustomerMembership.refundPending?` segnala esito di rimborso da confermare e non revoca prima della conferma. Il riferimento server del rimborso viene congelato sul periodo della richiesta.

`refundFailed?` distingue il fallimento definitivo: il piano conserva i benefici, il tentativo non si ripete automaticamente, e un nuovo `requestId` esplicito admin è necessario per ritentare il rimborso. Lo stesso token fallito non crea un altro rimborso. Esiti incerti conservano sempre il token originale anche dopo reload/cambio dispositivo e continuano dopo la scadenza. Una lettura provider tardiva non può annullare una richiesta di disdetta/rimborso inserita nel frattempo.

Export da `services/checkout-api/src/customer-memberships/index.ts`:

```ts
interface MembershipProviderState {
  reference: string; status: "pending" | "active" | "past_due" | "expired" | "refunded";
  startsAt: string | null; endsAt: string | null; cancelAtPeriodEnd: boolean;
  clientSecret?: string;
}
interface MembershipProvider {
  create(input: { membershipId: string; customerId: string; email: string; storeId: string; plan: CustomerPlan; requestId: string }): Promise<MembershipProviderState>;
  read(reference: string): Promise<MembershipProviderState>;
  cancel(reference: string, requestId: string): Promise<MembershipProviderState>;
  refund(reference: string, requestId: string): Promise<MembershipProviderState>;
}
interface MembershipServiceOptions {
  repository: OrderingRepository; provider: MembershipProvider;
  superadminEmails: string[]; now?: () => Date; id?: () => string;
}
function createCustomerMembershipService(options: MembershipServiceOptions): CustomerMembershipService;
interface CustomerMembershipService {
  plans(actor: IndividualActor | null, storeId: string, admin?: boolean): Promise<CustomerPlan[]>;
  savePlan(actor: IndividualActor | null, storeId: string, input: CustomerPlanInput): Promise<CustomerPlan>;
  publish(actor: IndividualActor | null, storeId: string, planId: string, revision: number): Promise<CustomerPlan>;
  current(actor: IndividualActor | null, storeId: string): Promise<CustomerMembership | null>;
  purchase(actor: IndividualActor | null, storeId: string, planId: string, requestId: string): Promise<CustomerMembershipPurchase>;
  reconcile(actor: IndividualActor | null, storeId: string, membershipId: string): Promise<CustomerMembershipPurchase>;
  cancelRenewal(actor: IndividualActor | null, storeId: string, membershipId: string, requestId: string): Promise<CustomerMembership>;
  memberships(actor: IndividualActor | null, storeId: string): Promise<(CustomerMembership & { customerId: string })[]>;
  refund(actor: IndividualActor | null, storeId: string, membershipId: string, requestId: string): Promise<CustomerMembership>;
  reconcileJob(customerId: string, storeId: string): Promise<JobOutcome>;
}
```

I test possono fornire un `OrderingRepository` transazionale in memoria e un provider finto conforme. Nel repository iniziale servono stores/memberships/orders/idempotency/events/cursor; il servizio gestisce automaticamente nuovi contenitori. L'operatore è una membership staff già presente; il superadmin coincide con superadminEmails. `createPromotionsOrderingServices` sullo stesso repository applica automaticamente il piano attivo anche senza cart.benefits. Provider `create` è idempotente per requestId; errore incerto lascia pending e lo stesso purchase riprende la creazione idempotente, non genera un altro ID membership. Nessun clientSecret in repository. `read` conferma attivazione solo con periodo valido. Il refund confermato revoca il piano senza modificare ordini. Ogni factory deve mantenere provider fuori dalle transazioni.
Stub pubblico packages/domain/src/customer-memberships.ts è vincolante. Client GET /v1/pilot/stores/:id/customer-plans, GET /customer-membership, POST /customer-membership/purchase {planId,requestId}, POST /customer-membership/:membershipId/reconcile, POST /customer-membership/:membershipId/cancel {requestId}. Admin GET/PUT /customer-plans/admin, POST /customer-plans/:planId/publish {revision}, GET /customer-memberships/admin, POST /customer-memberships/:membershipId/refund {requestId}. Nessun segreto persistito; clientSecret opzionale effimero soltanto nella purchase/reconcile. Stripe callback verificata dal runtime non da browser. Snapshot piano nel membership e snapshot breakdown con membershipId/discountCents nell'ordine. DTO CustomerMembership null se assente, heldOrders/usedOrders server-only. Addizione di membro/privilegio non affidata al client. I contratti pubblici di server factory/provider/repository per test devono essere dichiarati prima di implementazione, con memoria test e PostgreSQL produzione aventi stessi invarianti.

## Invarianti delle scritture
Owner checkout-api. Autenticazione da sessione, mai da ID browser. Account può leggere/scrivere solo sé; admin autorizzato per sede e relazione cliente. Ogni comando controlla precondizioni nella transazione che persiste dato, effetti e audit/outbox. Omissione conserva; null rimuove solo campi facoltativi. Confronto oggetti indipendente dall'ordine delle chiavi; array con ordine significativo preservato. Conflitto revision_conflict, input invalido invalid_input, ospite unauthorized, sede non propria forbidden/not_found. Risposte private no-store. Non modificare snapshot storici. Idempotenza dopo risposta persa, riconciliare prima di ripetere. UI preserva bozza su errore, invalidazione remota, risposta tardiva, cambio sede/unmount e non sostituisce expected per campi in conflitto. Successo solo dopo conferma canonica e bozza coerente.
