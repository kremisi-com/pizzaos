# Disegno interno

## Storage e risorse

`persistence` possiede l'adapter SQL, non le regole commerciali. `ordering_entity_records` ha PK(namespace,id), version bigint positiva, document jsonb oggetto e dimensioni store_id/customer_id/order_id/group_id nullable. Indici per namespace/dimensione/id consentono query bounded e non richiedono leggere payload estranei.

`ordering_entity_resources` ha soltanto PK(namespace,id). Materializzare una risorsa non crea un'entità economica. Per scrivere, validare e deduplicare prima le risorse e ordinarle bytewise in JS; INSERT delle righe risorsa nello stesso ordine, poi SELECT FOR UPDATE delle medesime righe in ordine deterministico. L'INSERT con PK coordina anche l'assenza concorrente. Non usare un lock globale. I futuri chiamanti possono dichiarare una risorsa di invariante oltre a quelle delle entità (es. fascia). Non aggiungere pulizia dei lock sotto traffico senza protocollo che impedisca di rimuovere una riga ancora in uso.

L'estensione S/X consolida duplicati con precedenza exclusive prima di SQL. L'INSERT ordinato ON CONFLICT DO NOTHING non aggiorna risorse esistenti. I lock vengono poi acquisiti nello stesso ordinamento globale, raggruppando soltanto risorse contigue con mode identico: FOR SHARE oppure FOR UPDATE con ORDER BY COLLATE C. Non separare tutte le exclusive dalle shared, perché invertirebbe l'ordine degli insiemi sovrapposti. Soltanto exclusive appartiene all'insieme che autorizza put/remove; nessun upgrade tardivo.

## Transazioni

write: pool.connect, BEGIN READ COMMITTED, SET LOCAL transaction_timeout, acquisizione risorse, callback, copia risultato, hook con sole modifiche effettive, COMMIT. READ COMMITTED dopo il lock vede l'ultimo writer committato. Nessun retry automatico: l'hook può ammettere un workflow remoto.

read: BEGIN REPEATABLE READ READ ONLY, timeout, callback con get/query, copia risultato, COMMIT. Nessun hook o lock esclusivo. Un handle ha un flag active; disattivarlo al termine della callback e in ogni finally. Controllarlo prima di ogni operazione, anche quando si conservano riferimenti alla funzione.

Su errore tentare ROLLBACK; se fallisce rilasciare la connessione come guasta. Non mascherare l'errore originale. Le chiamate async della callback devono essere awaitate dal chiamante. Il timeout database impedisce il commit tardivo ma non può fermare una Promise JS arbitraria.

## Validazione e scritture

Stringhe 1..200 senza NUL. Oggetti ref/dimension/query solo chiavi documentate. JSON validato ricorsivamente: oggetti plain (Object.prototype o null), proprietà stringa proprie enumerabili senza accessori; array senza buchi/proprietà extra; nessun undefined, numero non finito, oggetto speciale, ciclo o simbolo. La visita ammette riferimenti condivisi non ciclici; la serializzazione li duplica senza introdurre riferimenti persistenti. Canonicalizzazione ordina chiavi oggetto e conserva ordine array per confronto strutturale.

get legge una PK e ritorna documento/dimensioni distaccati. put verifica appartenenza della risorsa prima di SQL, confronta documento canonicalizzato e dimensioni correnti, usa INSERT versione1 o UPDATE incremento; un no-op non scrive. remove legge il before poi elimina solo se presente. L'hook riceve un change set consolidato per ref: before al primo cambiamento e after finale; insert+delete o ritorno esatto allo stato iniziale senza cambiamento osservabile non richiede hook. Conservare eventuale versione avanzata quando il documento viene riscritto più volte: il confronto di no-op per hook include versione secondo EntityRecord.

query costruisce solo predicati statici documentati con parametri bindati, namespace obbligatorio, dimensioni AND, afterId esclusivo e ORDER BY id COLLATE C. LIMIT default100 massimo1000. Nessuna autorizzazione implicita: i futuri repository di dominio applicano l'autorizzazione prima di comporre il filtro.

## Checklist

- isolamento scritture su risorse esistenti/assenti e ordine deterministico;
- concorrenza risorse disgiunte stessa sede/sedi diverse;
- get/query distaccati, consistenza multiquery e handle chiusi;
- no-op e versioni, input rigorosi, scritture senza risorsa rifiutate;
- hook/SQL/dato atomici e nessuna callback ritentata;
- timeout PostgreSQL18 e connessione guasta scartata;
- observer solo fasi/durate, senza dati o parametri;
- schema/test isolati, nessun accesso a cloud o database applicativo;
- integrazione canonica/migrazione rimangono unità separate da completare.
