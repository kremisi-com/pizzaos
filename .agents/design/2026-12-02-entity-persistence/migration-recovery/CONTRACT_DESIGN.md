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

## Privilegi del ruolo applicativo

API pubblica amministrativa dello storage: `configureOrderingApplicationRole(connection: PoolClient, role: string): Promise<{role: string; tables: number}>`, esportata da entity-ordering-repository.ts. Il caller possiede una transazione e ne decide commit/rollback. Richiede schema installato, ruolo esistente distinto dall'owner con privilegi amministrativi effettivi. Identificatori ammessi: lettera/underscore iniziale, poi lettere/cifre/underscore, lunghezza1..63; input invalido o ruolo inesistente → errore con code invalid_storage_role prima di modificare grant.

Concede USAGE sullo schema corrente e CRUD sulle tabelle di dati/indici/risorse del writer per entità e sui contributi Realtime. Il controllo storage conserva soltanto SELECT e UPDATE della colonna id (necessario al lock condiviso PostgreSQL), nessun diritto di cambiare mode/pausa/hash. Il marker amministrativo Realtime è soltanto leggibile. Le ricevute temporanee sono SELECT/INSERT e non cancellabili/modificabili dall'app. Revoca prima i grant diretti precedenti su queste tre tabelle riservate: aggiungere grant ristretti non elimina privilegi più ampi derivati dai default.

Verifica i privilegi effettivi dopo l'assegnazione; se owner/membership/PUBLIC o altri grant ancora consentono UPDATE(mode/writes_paused), DELETE/UPDATE/TRUNCATE ricevute o scritture sul marker, rigetta code invalid_storage_role. Il caller annulla l'intera transazione. Non rimuove grant da PUBLIC o da altri ruoli, non crea/ruota credenziali e non cambia identità o contenuti commerciali. Non concede ammissioni Workflow.

Esempio osservabile: ruolo app che aveva ricevuto ALL dal default → dopo configurazione, transazione canonica su preferenze riesce, lettura dopo restart uguale; UPDATE pausa e DELETE ricevute sono negati. Un ruolo owner non può diventare limitato tramite REVOKE e viene rifiutato. Un grant vietato via PUBLIC resta vietato da questa precondizione e causa rollback anziché dichiarare il ruolo sicuro.

Il CLI migrate applica anche questa configurazione nella stessa transazione soltanto quando `PIZZAOS_DATABASE_APPLICATION_ROLE` è impostata esplicitamente; senza variabile installa soltanto lo schema. La procedura online richiede il ruolo app esplicito e la prova effettiva prima dell'attivazione.

Nomi SQL pubblici per i controlli dei privilegi: `ordering_storage_control` (id,mode,source_hash,restored_hash,writes_paused,rollback_open,counts); `ordering_entity_write_receipts` (id); `realtime_entity_state` (id,model_version). Il DDL esportato rimane la fonte completa dei tipi/constraint. Le altre tabelle del writer hanno prefisso esatto `ordering_entity_`; contributi Realtime `realtime_entity_values` e `realtime_entity_grant_sources`. Queste ultime sono CRUD per il writer, il marker resta amministrativo. Il grant USAGE riguarda soltanto lo schema corrente, nessun accesso implicito a schemi di altre fixture.
