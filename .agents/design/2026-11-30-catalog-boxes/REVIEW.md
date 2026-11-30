# Riesame Box dal catalogo

## Perimetro e risultato

Box e Menu condividono contratti, risoluzione, prodotti ammessi e prezzo fisso con variazioni. Box mantiene gruppi multipli, quantità/intervalli, ripetizioni e contenuto fisso dal catalogo. Prodotti fuori dal menu corrente esclusi. Le vecchie Box non vengono convertite o associate in base ai nomi: l'admin richiede riconfigurazione esplicita, conservando i dati commerciali. Nessuna modifica al menu live è stata eseguita.

## Contratti e confini

`meal`, `MealStep`, `MealSelection` e `resolveMealComposition` sono condivisi. Quantity delle scelte, ingredienti, allergeni, prezzi e snapshot sono coerenti fra individuale, gruppo, aggiunte, checkout, riordino e riepiloghi. Il servizio conserva l'autorità economica e sulle riserve; il client riceve riferimenti senza dosi. Nessun import tra applicazioni o verso implementazioni di servizio. Nessuna migrazione DDL necessaria.

## Verifiche

Test SDD sviluppati da agente distinto con accesso iniziale soltanto a requisiti e contratti; RED iniziale registrato per quantità, inclusi e API. La revisione successiva ha aggiunto regressioni per risorse condivise, prezzi grandi e informazioni alimentari. In totale 62 nuovi test mirati: dominio 22, HTTP 22, admin 5, client/storage 13.

Il riesame ha corretto il fingerprint delle aggiunte dipendente dall'ordine di selezione, la disponibilità che sommava due volte scorte condivise, l'arrotondamento di somme monetarie intermedie e la perdita di informazioni alimentari esplicite dei Prodotti ordinari. La ricerca delle disponibilità mantiene casi che richiedono provare alternative, anche fra gruppi. Smoke locale con 30 gruppi, 100 alternative e 3.000 unità: scorta insufficiente rilevata in 53 ms; composizione valida trovata in 254 ms (misure indicative della macchina locale).

Esecuzione estesa dominio/servizio: 889 test superati, 22 saltati dalle suite che richiedono risorse esterne. Le prove browser `box-editor.spec.ts` e `product-types.spec.ts` verificano admin → bozza → pubblicazione isolata → client → carrello → preventivo, mantenendo il percorso Menu. La Box da 16,50 euro con due variazioni da 1 euro produce 18,50 euro. Controlli mobile 320/390 px, nessun overflow orizzontale e conferma nel viewport; screenshot controllati anche per layout admin desktop/mobile.

Suite complete admin/client: 545 test superati in 97 file, senza fallimenti. In totale 1.434 test superati fra applicazioni, dominio e servizio, oltre ai 22 skip dichiarati. La prima esecuzione client sotto carico aveva due timeout di attesa iniziale: entrambi passati nella riesecuzione mirata e nella suite completa finale a due worker.

Lint e typecheck dei moduli interessati, build client/admin in directory isolate e build del servizio superati. I file Next generati sono stati ripristinati allo stato precedente alle build. Controlli di architettura e collegamenti locali della documentazione superati. Due percorsi browser Box/Menu superati; dopo l'ispezione visiva è stato corretto il margine interno del gruppo Box a 320 px e il relativo percorso browser è passato nuovamente. Un tentativo browser intermedio era stato interrotto da Fast Refresh durante modifiche concorrenti; le prove finali sono state eseguite con codice congelato.

## Limiti delle evidenze

Le prove usano fixture isolate e non attestano pubblicazione o collaudo online. Gli ordini storici conservano i propri snapshot. Modifiche preesistenti nel checkout sono state tenute separate dalle modifiche della richiesta.
