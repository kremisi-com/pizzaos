# Contratto pubblico della conversione preparatoria

Entry point `services/checkout-api/src/ordering-snapshot-conversion.ts`. Tipi JSON condivisi dal modulo persistence, nessun accesso al database richiesto per questi metodi.

```
interface SnapshotEntity {
  ref: { namespace: string; id: string };
  document: JsonDocument;
  dimensions: { storeId?: string; customerId?: string; orderId?: string; groupId?: string };
}
interface SnapshotComparison {
  matches: boolean;
  sourceHash: string;
  restoredHash: string;
  records: number;
  namespaces: Record<string, number>;
}
decomposeOrderingSnapshot(snapshot: unknown): SnapshotEntity[];
restoreOrderingSnapshot(entities: readonly SnapshotEntity[]): JsonDocument;
compareOrderingSnapshot(snapshot: unknown, entities: readonly SnapshotEntity[]): SnapshotComparison;
```

Le funzioni sincrone restituiscono copie JSON pure. Gli hash sono SHA256 esadecimali64; oggetti confrontati strutturalmente (chiavi in ordine irrilevante), array ordinati. L'ordinamento dei record restituiti è deterministico; l'ordine dei record forniti al restore è irrilevante. Il rapporto conta ogni record una volta, inclusi metadati di recupero. Nessun log del contenuto privato.

Gli errori espongono code `invalid_ordering_snapshot` (sorgente non valida o proprietà top-level sconosciute) o `invalid_snapshot_entities` (record incompatibili, duplicati o incompleti). Un'entità alterata strutturalmente compatibile può produrre un restore diverso e matches=false; nessun controllo deve certificare uguaglianza parziale. Se il formato include un manifest d'integrità, alterazioni possono essere rifiutate direttamente.

I namespace e la rappresentazione interna sono privati di questa conversione: i test verificano località, completezza e determinismo senza imporre nomi SQL. I record vengono destinati allo storage canonico durante la successiva unità d'integrazione; questa funzione da sola non è un nuovo writer live.

Forme dei contenitori: memberships/events/groupPaymentNotifications sono array; cursor è intero legacy; gli altri root sono oggetti. Nested: orderPush {subscriptions:[],messages:[]}; operationalEmails {messages:[],revisions:{},sequence:intero}; analytics {entries:{}}; delivery {riders:{},assignments:{},issues:{}}; promotions {programs:{},coupons:{storeId:[]},terms:{},movements:[]}; stores values possono avere ingredients:[]; orders values additions?:[]; groups values participants:[],payments?:[]. groupLimits contiene array di numeri; protectedOrderCalendars mappa sede→data→array slot. I valori economici completi si preservano senza inventare proprietà assenti o imporre regole commerciali nuove.

sequence email, quando presente, è safeinteger non negativo. I record reservations possono essere indicizzati in sorgente per orderId oppure additionId: la dimensione orderId delle riserve aggiunta deve identificare l'ordine proprietario, con la sua sede, non l'additionId. Un proprietario non verificabile non viene inventato. Payload/metadati spuri non possono produrre matches=true; il manifest è soltanto topologia/integrità, mai contenitore economico supplementare.
