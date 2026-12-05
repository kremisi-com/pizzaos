# Disegno interno: letture coordinate

Introdurre provider operativo sotto il layout persistente e isolato dalla demo. Possedere lì port HTTP e registro di richieste per chiave completa; conservare `no-store` e cookie same-origin. Nessun registro globale server e nessun nuovo snapshot in localStorage. Prima migrazione: tema, shell individuale e schermata; mantenere facade pubbliche delle feature per vista `all` e test.

Leggere hint/draft con helper esistenti; avviare sessione e sedi indipendentemente. Dopo validazione sede avviare contesto e catalogo in parallelo. La shell monta la modalità operativa solo dopo il contesto, passando gli snapshot/stati già ottenuti; le feature non ripetono automaticamente il bootstrap. Lo storico può partire quando l'identità lo consente, ma il suo risultato non blocca menu/carrello. Il checkout aspetta le verifiche economiche, non una variabile `loaded` indistinta.

Il tema riceve snapshot/identità dal coordinatore anziché avviare una propria catena su ogni pathname. Mantenere fallback logo e palette previsti; non promuovere dati identità parziali a catalogo completo. Non introdurre endpoint aggregati o dipendenze nuove in questo incremento.

Rischi: callback instabili e key di vista possono causare remount/riletture; verificare il vero ciclo route col browser. Non rendere persistente tutto il checkout per risolvere la sola deduplica.

Checklist: R1 registro richieste condiviso e retry; R2 grafo parallelo con gate modalità; R3 storico distinto; R4 caratterizzazione selezione e stop su nuove precedenze; R5 snapshot parziale distinto; R6 confini pubblici/demo/vista all preservati.
