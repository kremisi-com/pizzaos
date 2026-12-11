# Verifica telefono e integrazioni della piattaforma

## Decisioni approvate

Andrea richiede SMS e WhatsApp tramite Twilio Verify, con account/mittente e costi PizzaOS. Nuovi numeri e modifiche richiedono verifica; i numeri preesistenti restano utilizzabili senza dichiararli verificati. Il superadmin gestisce separatamente verifica, Stripe ed email; una procedura comune controlla la preparazione al lancio. Test e produzione restano separati. Registro estendibile a fatturazione futura, senza integrare Billy ora. Collaudo reale dopo configurazione delle credenziali; nessuna prova simulata attestata come online.

## Ownership e scritture

checkout-api possiede registro, policy, segreti, autorizzazioni e persistenza. domain espone contratti; admin e client consumano HTTP. Configurazioni expected/value per campo, omissione conserva, null non ammesso. Commit configurazione + audit atomico con lock; verifica superadmin nel servizio. Stessa integrazione/campo in conflitto rifiuta tutto il comando; campi indipendenti convivono. Provider esterni ai lock. Operazioni in corso e webhook conservano il contesto originario. Nessun comando trasforma il database test in produzione.

Il numero verificato è una prova legata a account, candidato normalizzato, telefono atteso e richiesta. Non scrive il contatto finché il chiamante conferma; la scrittura contatto/profilo consuma la prova nella stessa transazione account e aggiorna revisioni. Esiti incerti riletti, mai ritentati automaticamente con nuove precondizioni. Salvataggi vecchi non aggirano la verifica. Storico ordine immutato. Recuperi economici preesistenti non vengono bloccati.

## Sequenza

1. Registro estendibile e controlli server provider.
2. Verifica e prove persistenti, migrazione legacy e contratti contatto/profilo.
3. Console e schermate cliente con stato esplicito, bozze preservate e riconciliazione.
4. Verifica integrata, documentazione corrente, copertura MCP panel e collaudo provider separato.

Non introdurre UI per segreti o modalità simulata nel runtime operativo. Configurazioni iniziali preservano Stripe/email già attivi; verifica inizialmente disattivata, senza permettere nuovi telefoni non verificati. Limiti/budget richiesti prima dell'abilitazione. Le email di accesso non dipendono dalla sospensione di email operative/marketing.
