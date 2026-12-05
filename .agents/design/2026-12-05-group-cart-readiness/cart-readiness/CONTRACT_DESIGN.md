# Contratti pubblici del task

Modulo app-local: apps/client/src/features/group-order/group-cart-readiness.ts, consumato dalla propria feature. Dipendenze esclusivamente dai tipi/validatori pubblici @pizzaos/domain.

```ts
import type { GroupSnapshot, IndividualStore } from "@pizzaos/domain";
export interface GroupCartIssue {
  participantId: string;
  participantName: string;
  lineIndex: number;
  productId: string;
  productName: string;
  reasons: string[];
}
export interface GroupCartReadiness { pending: boolean; issues: GroupCartIssue[]; }
/** No writes. Current unpaid lines only; preserves participant/line order. */
export function inspectGroupCart(group: GroupSnapshot, store: IndividualStore | null,
  promotionCatalogs?: Readonly<Record<string, IndividualStore>>): GroupCartReadiness;
```

Precondizioni: GroupSnapshot e cataloghi provenienti dai contratti pubblici della stessa sede. store null => pending true. Una promotionActivationId senza catalogo dedicato => pending true per le righe non congelate. Snapshot pagati/bloccati esclusi. Gli indici si riferiscono soltanto al gruppo fornito. Nomi tecnici non vanno visualizzati come spiegazioni. Nessuna mutazione di argomenti, storage, revisioni, riserve, quote o provider.

UI pubblica già esistente (nessuna nuova API di scrittura): PersistentGroupScreen in apps/client/src/features/group-order/components/persistent-group-screen.tsx. Props pertinenti: api: GroupOrderingApi, individualApi: IndividualApi, groupId?: string, initialGroup?: GroupSnapshot, view?: "cart" | "checkout" | "menu" | "share", refreshVersion?: number, storePromotionsApi?: StorePromotionsClientApi, contactApi?: CustomerContactApi. Una pagina cart con dati validi espone link Vai al checkout → con href /ordina/checkout; un clic su dati invalidi cancella la navigazione e presenta Correggi il carrello e i motivi sulle righe. Una vista checkout diretta con dati invalidi mostra Carrello condiviso; non chiama api.quote prima di correggere la composizione nota invalida. Contratti economici esistenti restano invariati.

Per fixture isolate GroupOrderingApi espone: context, leave, cancel, create, read, join, transfer, rename, replaceLines, removeParticipant, close, quote, checkout, recover, payShare, reconcileShare, refundShare. IndividualApi session/catalog sono le letture necessarie; altre operazioni non previste devono fallire nei test. session actor opzionale; GroupSnapshot ha ruolo host e partecipanti {id,name,host,lines,payment?}; righe {productId,quantity,optionIds,notes,selections?,mealSelections?,kind?,promotionActivationId?}. Le chiamate autorizzate da una modifica esplicita restano replaceLines revisionata; il controllo non deve chiamarla.
