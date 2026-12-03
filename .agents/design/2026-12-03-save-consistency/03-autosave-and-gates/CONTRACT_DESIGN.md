# Contratti della fase 03

Modulo pubblico app-local `apps/admin/src/features/autosave` (entry point index.ts), senza regole di sede, inventario o HTTP.

```ts
type SaveState = 'idle' | 'pending' | 'saving' | 'failed' | 'conflict' | 'uncertain';
type SaveFailure = 'failed' | 'conflict' | 'uncertain';
type Reconciliation<T> = { kind: 'confirmed'; value: T } | { kind: 'unapplied' } | { kind: 'conflict'; error?: unknown };
interface SaveAdapter<T,C> {
  same(left:T,right:T):boolean;
  changes(baseline:T,draft:T):C|null;
  save(changes:C):Promise<T|false>;
  rebase(local:T,submitted:T,confirmed:T):T;
  canSave?():boolean;
  classify?(error:unknown):SaveFailure;
  reconcile?(baseline:T,submitted:T,changes:C):Promise<Reconciliation<T>>;
}
interface AutosaveSnapshot<T> {
  readonly draft:T;
  readonly baseline:T;
  readonly state:SaveState;
  readonly error:unknown;
  readonly queued:boolean;
  readonly hasUnsavedChanges:boolean;
}
interface AutosaveController<T> {
  getSnapshot():AutosaveSnapshot<T>;
  subscribe(listener:()=>void):()=>void;
  setDraft(draft:T):void;
  enqueue(draft:T):void;
  retry():void;
  receiveRemote(value:T):boolean;
  reset(value:T):void;
  dispose():void;
}
declare function createAutosaveController<T,C>(initial:T,adapter:SaveAdapter<T,C>):AutosaveController<T>;
```

Il controller conserva una snapshot stabile fra transizioni e non modifica i dati passati agli adapter. setDraft aggiorna la bozza senza scrivere; enqueue richiede il salvataggio e accorpa i dati in attesa, conservando l’ordine delle scritture. Una sola scrittura in corso. canSave false mantiene pending senza timer o richieste. changes null non scrive e non produce errori. subscribe restituisce unsubscribe; dispose impedisce nuove richieste, modifiche e notifiche da risposte tardive. reset è esplicito, azzera coda/errori e richiede assenza di una richiesta attiva. receiveRemote adotta dati solo se pulito, senza coda, errore o richiesta.

Al successo rebase conserva digitazioni successive, anche senza blur, e le modifiche accodate. Se rebase fallisce, baseline e bozza non vengono aggiornate parzialmente e la coda si ferma. false è un errore noto (failed). Gli altri errori sono classificati dall’adapter; default failed. Nessun retry spontaneo. enqueue dopo un errore è un nuovo tentativo esplicito, come retry; se l’esito precedente è uncertain, prima riconcilia la richiesta precedente, mai riscrivere alla cieca. confirmed adotta il canonico e riallinea la bozza con rebase; unapplied permette la stessa precondizione iniziale; conflict ferma. Una riconciliazione fallita o assente mantiene uncertain senza scritture.

## Contratti del form e della composizione

StoreConfiguration conserva onSave e aggiunge `onReconcile?: (draft:IndividualStore, original:IndividualStore) => Promise<Reconciliation<IndividualStore>>`. La callback opzionale `onSaved?: () => void` conferma soltanto dopo una risposta riuscita e un rebase coerente con bozza pulita; un conflitto accodato non mostra un falso successo. Il form usa il controller condiviso per Profilo e Magazzino; creazione esplicita, indirizzo confermato, trigger, testo dei pulsanti e protezione navigazione restano invariati. In caso uncertain il feedback conserva il messaggio neutro esistente e Riprova salvataggio; non dichiara che la scrittura sia sicuramente fallita o riuscita. Callback onSave true/void restano ammesse nei fixture e sono normalizzate dal form.

IndividualApiError mantiene code/message e aggiunge status opzionale e `uncertain` booleano. Errori di trasporto o lettura risposta di una mutazione e HTTP5xx sono uncertain; un 409 revision_conflict è conflict, gli errori noti 4xx restano failed. I normali GET non diventano scritture. Riprova di una mutazione incerta legge prima catalog: tutti i valori desiderati presenti -> confirmed; tutti gli expected ancora presenti e creazioni assenti -> unapplied; altri casi -> conflict. Mai adottare valori expected nuovi di nascosto. Nessuna nuova API backend.

Una risposta di un editor dismesso o di un’altra sede non aggiorna editor, toast o selezione correnti. Una lettura catalogo iniziata prima/durante una scrittura non retrocede il canonico già confermato: viene scartata e riletta dopo la coda. Gli aggiornamenti remoti ricevuti durante il salvataggio vengono recuperati senza polling e senza cancellare la bozza. Una normale scrittura Magazzino non aggiunge una rilettura se non c’è un’invalidazione/race da recuperare.

## Concorrenza durante il rebase

Per un campo modificato dopo l’invio: se il canonico è cambiato sullo stesso campo rispetto all’invio, e non coincide già con il valore desiderato, la coda si ferma con revision_conflict conservando la bozza. Esempio: invio stock10→12, poi nome locale Farina00; risposta stock12/nomeIntegrale modificato altrove: nessun secondo invio con expected Integrale. I campi indipendenti continuano a convivere. Revisioni, date protette, orari derivati e slot generati sono metadati; per il calendario si confrontano i giorni ignorando la revisione e si riusa la revisione canonica.
