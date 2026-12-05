# Contratto applicativo definitivo per i test indipendenti

Questa integrazione sostituisce le firme indicative del piano per il solo coordinatore. Owner: composizione client. Entry pubblico: `apps/client/src/composition/ordering-data/index.ts`. Nessuna dipendenza aggiuntiva.

```ts
import type { IndividualApi, GroupOrderingApi, IndividualSession, IndividualStore, GroupContext, UpdateSignal } from "@pizzaos/domain";
export interface OrderingData {
  readonly individual: IndividualApi;
  readonly groups: GroupOrderingApi;
  invalidate(signals?: readonly UpdateSignal[]): void;
  reset(): void;
  peekSession(): IndividualSession | undefined;
  peekStores(): IndividualStore[] | undefined;
  peekCatalog(storeId: string): IndividualStore | undefined;
  peekContext(storeId: string): GroupContext | undefined;
  getSessionEpoch(): number;
  subscribeSession(changed: () => void): () => void;
}
export declare function createOrderingData(ports: { individual: IndividualApi; groups: GroupOrderingApi }): OrderingData;
```

Ogni istanza appartiene a un browser/host/modalità; nessuno stato condiviso tra istanze. `individual.session/stores/catalog` e `groups.context` riusano successi validi e condividono letture identiche in volo; `peek` espone soltanto successi ancora validi. Errori non diventano risultati vuoti e una nuova lettura dopo errore ritenta. Sedi/gruppi diversi non condividono risultati.

`invalidate()` o `invalidate([])` invalida tutte le letture; un segnale catalog/configuration invalida catalogo della sede e lista sedi, non sessione/contesto. orders/wallet/promotions non invalidano il catalogo. groups/context invalida i contesti. access invalida tutto. Revisioni duplicate della stessa tupla scopeKind/scopeId/topic non invalidano di nuovo; la revisione è opaca. Topic sconosciuto nello scope corrente richiede invalidazione conservativa.

Se invalidato durante una lettura, i consumer attendono una rilettura della generazione attuale, senza ricevere come fresco il risultato invalidato. I consumer concorrenti condividono anche quella rilettura. `reset()` cambia epoca e scarta tutti i risultati; le Promise della vecchia epoca rifiutano con errore `code: "superseded_read"` senza consegnare dati precedenti. Nuova sessione confermata con diverso actor/permessi cambia epoca e scarta le altre risorse; i subscriber vengono notificati. Refresh con identità invariata non cambia epoca.

Ordini e letture del gruppo dettagliato non vengono conservati tra chiamate; quote e tutte le mutazioni passano sempre ai port originali, con gli stessi argomenti e risultati/errori. Le mutazioni non condividono Promise né creano retry. Dopo qualunque mutazione (anche errore incerto) invalidare i contesti e cataloghi/sedi: una lettura successiva deve consultare il servizio. Non invalidare/promuovere un preventivo autonomamente nel coordinatore.

Una sessione non disponibile non è ospite. Un vero successo vuoto è memorizzabile. Gli importi e i dati pagamento non entrano in questa cache. Non occorre testare strutture interne o UI del provider per il contratto puro.

Un errore unauthorized/forbidden durante lettura ritira le risorse protette e notifica il cambio epoca una volta, senza ritentare automaticamente la richiesta rifiutata. Una sessione tardiva dopo reset è rifiutata come le altre letture tardive. L'ordine della lista di permessi non cambia l'identità autorizzativa.

Un rifiuto tardivo di una lettura dell'epoca precedente è `superseded_read` e non revoca la sessione corrente. Una mutazione precedente conserva il proprio errore originale ma non cambia epoca/sessione del nuovo account se termina con unauthorized/forbidden; rimane ammessa l'invalidazione prudente delle risorse business già prevista dopo ogni scrittura.

Se una identità è già stata confermata ma la sessione è ora invalidata, prima di delegare contesti, letture protette o mutazioni verificare la sessione condivisa. La stessa identità permette una sola delega; un cambio epoca rifiuta con `superseded_read` prima della delega dell'intento precedente, senza eseguirlo per il nuovo account. Non introduce retry di scritture. In assenza di una precedente identità confermata i port mantengono il proprio contratto iniziale; le shell attendono la sessione prima di presentare la modalità iniziale.

La feature individuale accetta `preferredStoreId?: string`: è la sede scelta dalla composizione entro le sedi ammesse, usata quando manca un draft valido; un riferimento estraneo non apre una sede estranea. Un draft valido mantiene la propria sede. La scelta di usare la sede ricordata nel pilota multisede è approvata da Andrea.

Per il ritorno caldo la feature individuale accetta `initialData?: { session: IndividualSession; stores: IndividualStore[]; store: IndividualStore; cart: IndividualCart }`. La composizione fornisce soltanto snapshot completi e validi della stessa epoca/sede: menu/carrello li mostrano dalla prima renderizzazione, senza convertirli in prezzi verificati o saltare la lettura iniziale dello storico al checkout. Nel gruppo `initialCatalog?: IndividualStore` e `initialSession?: IndividualSession` hanno la stessa semantica; una sede diversa da `initialGroup.storeId` non viene usata come catalogo iniziale.
