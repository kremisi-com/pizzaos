- [x] **verifiche**: classificazione, CI differenziata e suite periodica
- [x] **rilascio**: riconciliazione, promozione selettiva, estensione grafica
- [x] **cms**: consenso, strumenti editoriali, prove e documentazione

Implementazione e prove locali. 119 test Node su selezione, copertura e rilascio, 66 test landing, 19 su PostgreSQL, OAuth e registro, 9 + 2 scenari pilota. La prima esecuzione su C è stata interrotta per spazio, la ripetizione su D è riuscita. Il limite OAuth è stato isolato per scenario senza cambiare la soglia del servizio. I due diff storici 9de47abc e b21b3d69 richiedono entrambi il percorso completo. Il registro del run 50282927748 è leggibile con i quattro ID.

Revisione indipendente e specialisti di rilascio e CMS. Corretti la verifica separata dei risultati, i controlli di main e tentativo, il vincolo al registro GitHub, la classificazione degli stili, il recupero uniforme documentato, il consenso successivo nello stesso browser e i campi nullable. Verifiche GitHub, pubblicazione, consenso reale e tempi dei percorsi mirati richiedono evidenze distinte.
