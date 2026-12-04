# Requisiti del rilascio coordinato

Il workflow su main (o dispatch soltanto su main) serializza i rilasci senza interrompere un rilascio in corso. Controlli locali prima della migrazione; credenziale owner solo nello step migrazione del job dedicato, mai nel job di build/deploy o negli artefatti. Environment GitHub Production limitato a main e protetto da revisore. Un errore di migrazione impedisce ogni staging/pubblicazione dipendente. I quattro manifest Vercel disabilitano la creazione automatica da Git.

Staging: preparare API, admin/rider, client e landing della medesima SHA senza assegnare i domini pubblici. Non pubblicare durante lo staging. Per ogni candidata verificare ID progetto/team esatti, SHA, target production e stato READY. Un errore interrompe il processo e non produce un manifest autorizzabile.

Pubblicazione: richiede un manifest di esattamente quattro deployment, uno per progetto noto, stessa SHA valida (40 cifre hex), nessun duplicato. Verificare che sia ancora HEAD di main; rileggere i quattro deployment autorevoli e verificare nuovamente tutti i metadati, quindi ricontrollare schema/permessi del runtime. Solo dopo tutti i controlli positivi promuovere nell'ordine API, admin, client, landing. Nessuna promozione se una verifica fallisce. Un errore o risposta incerta durante promozione ferma il resto, senza retry automatico né rollback del database. Successo soltanto dopo tutte le conferme. Nessuna promessa di atomicità tra alias di progetti distinti.

Manifest ed errori non contengono segreti. La CI non può autenticarsi in modo interattivo né creare nuovi progetti Vercel. Il token è disponibile solo negli step Vercel; URL database soltanto negli step che ne hanno bisogno.
