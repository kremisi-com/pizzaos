# Contratto proposto: letture operative

Owner: entry pubblico app-local della composizione. Le feature ricevono valori tramite props/port; queste firme non autorizzano import verso la composizione dalle feature.

```ts
import type { IndividualSession, IndividualStore, GroupContext } from "@pizzaos/domain";
export interface OrderingReadScope {
  readonly sessionEpoch: number;
  readonly host: string;
  readonly mode: "operational";
}
export interface OrderingReadPort {
  /** Sessione corrente, errore distinto da ospite confermato. */
  session(scope: OrderingReadScope): Promise<IndividualSession>;
  /** Sedi visibili nell'host/sessione; [] è soltanto successo vuoto. */
  stores(scope: OrderingReadScope): Promise<readonly IndividualStore[]>;
  /** Contesto autorevole per sede, mai derivato dai soli marker browser. */
  context(scope: OrderingReadScope, storeId: string): Promise<GroupContext>;
  /** Catalogo della sede richiesta; un errore non cancella il draft. */
  catalog(scope: OrderingReadScope, storeId: string): Promise<IndividualStore>;
}
```

Precondizioni: scope attuale e sede consentita dall'host; nessun ID account imposto dal browser come autorizzazione. L'epoca serve a separare letture, il servizio verifica l'accesso. Postcondizioni: risorsa e scope coincidono con la richiesta; richieste equivalenti simultanee condividono il trasporto. Un cambio scope impedisce applicazione al consumer nuovo, anche se la vecchia Promise termina.

Errori: distinguere rete/servizio, accesso revocato e successo vuoto; mantenere i codici esistenti dei port HTTP. Nessuna deduplica di checkout, reconcile, trasferimenti o pagamenti. Esempio: catalogo A non può soddisfare una richiesta per B; due letture di A nella stessa generazione possono condividere il risultato.

I tipi di stato e il protocollo di invalidazione sono nel contratto dell'incremento successivo; eventuali modifiche ai contratti dominio richiedono owner e verifica separati, non una deep import.
