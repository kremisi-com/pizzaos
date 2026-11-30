# Riesame categorie non visibili

## Comportamento implementato

Lo switch richiesto è immediatamente dopo **Modifica nome**, con occhio a sinistra e occhio sbarrato a destra. Sinistra visibile, destra nascosta; stato e nome italiano accessibili, controllo nativo utilizzabile da tastiera e focus visibile. `hidden` segue bozza, autosalvataggio e pubblicazione; nessun nome, prezzo o contenuto commerciale è stato modificato.

Categorie nascoste e prodotti restano modificabili nell'admin e selezionabili nelle composizioni. Anteprima e menu cliente non mostrano le categorie nascoste. `standaloneAvailable: false` distingue il divieto di vendita singola dalla disponibilità del componente: Box/Menu mantengono ricette, quantità, personalizzazioni, scorte e allergeni. La presenza anche in una categoria visibile consente la vendita singola. Abbinamenti, aggiunte e API rispettano il vincolo; carrelli precedenti restano da correggere senza cancellazione automatica. Storico e quote pagate mantengono i contratti esistenti.

## Verifiche locali

35 nuovi test indipendenti su confini pubblici e HTTP: admin 5, client 10, servizio 20, tutti superati nell'esecuzione finale. Test sviluppati da agente distinto sui requisiti/contratti, senza accesso iniziale all'implementazione. La prima esecuzione RED riguardava fixture e selettori: duplicazione delle bozze dopo pubblicazione, categoria admin attiva e metodi opzionali del mock aggiunte. Correzioni limitate ai test.

La suite estesa ha eseguito 1.491 test: tutte le 1.434 regressioni preesistenti sono passate; 22 test di integrazione esterna sono rimasti saltati. Durante quella esecuzione, 8 casi dei nuovi file erano stati caricati prima della correzione delle fixture: ripetuti sui file congelati, i 35 nuovi casi passano tutti. Nessuna modifica produttiva è stata necessaria per quei fallimenti.

Typecheck dominio/admin/client/servizio, lint dei moduli interessati, build client/admin in directory isolate e build servizio superati. Controlli di architettura, documentazione del repository e collegamenti locali superati. Configurazioni Next generate ripristinate allo stato iniziale.

Browser `tests/menu-ordering/hidden-menu-categories.spec.ts`: cambio via Space e salvataggio bozza, isolamento prima della pubblicazione, pubblicazione, categoria e card singola assenti, componente ancora selezionabile nella Box, carrello leggibile e preventivo corretto; tentativo singolo via HTTP respinto con `product_unavailable`. Screenshot ispezionati a 1440 e 390 px: switch accanto al comando, icone nel verso richiesto, nessun overflow orizzontale.

## Limiti delle evidenze

Prove con fixture isolate, senza modifiche ai contenuti live e senza nuovo collaudo online. Prodotti esterni alla bozza corrente restano esclusi. Il campo è nello snapshot JSON: nessuna migrazione DDL necessaria.
