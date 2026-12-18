# Note libere degli ordini

Rischio critico per visibilità rider, ciclo di vita, cancellazione e integrità di ordini e pagamenti. Restano disponibili le note con avvertenza. Nessun recupero delle preferenze personali sospese.

## Accettazione indipendente

Usare valori distinti per note generali originarie e modificate, prodotto, portata, partecipante, aggiunta, consegna. L'avvertenza deve essere visibile e accessibile senza cambiare il nome del campo. Il rider autorizzato riceve solo eventuali istruzioni di consegna esplicite, mai una nota preesistente. Assenza sul trasporto effettivo email, anche su retry di messaggi precedenti, push, AI, analytics e diagnostica. Controllare i gruppi anche per i pagatori. Nessuna modifica agli importi, scelta prodotti, stato, pagamenti, rimborsi o permessi esistenti.

## Conservazione e invarianti

Il servizio checkout-api è proprietario. In una transazione per ordine verificare stato finale, scadenza, contestazioni e risorse dipendenti, escludendo le scritture concorrenti. Nessuna scadenza calcolata dalla creazione per ordini attivi. Esempi a sette giorni meno un millisecondo, al limite e oltre, ordine contestato, rilascio del vincolo, doppia esecuzione, riavvio, timeout dopo commit, tentativo obsoleto e altra sede. Non rigenerare note eliminate da snapshot, gruppi o chiavi di ripetizione. I backup e le comunicazioni già consegnate hanno cicli separati. La cancellazione non genera notifiche o nuovi movimenti economici.

Il solo campo facoltativo «Istruzioni per la consegna» è nel carrello completo a domicilio (anche gruppo e banco), omesso al ritiro, mai derivato da note. Stessi permessi e precondizioni del carrello e del preventivo, host per il gruppo. Una modifica alle sole note conserva le istruzioni. Ripetizione con stessa chiave e stessa richiesta dopo rilettura, nessun cambio implicito di revisione. Mantenere bozze indipendenti e ignorare risposte tardive di altre risorse.
La sospensione è una procedura tecnica del gestore, senza API pubblica. Verificare sede, ordine e stato atteso del vincolo sotto lock, rifiutare ordini già ripuliti. Rileggere dopo esito incerto. Primo passaggio utile dopo rilascio, senza proroga. I record storici senza data certa decorrono per prudenza dalla prima osservazione dello stato finale.

## Riscontri locali

Le revisioni indipendenti generale e specialistica hanno individuato filtro HTTP, passaggio al gruppo, svuotamento, copie di produzione e promozioni, inventario del reset, idempotenza e proiezione cliente dopo la pulizia, sospensione concorrente e rimborsi tardivi di un gruppo riaperto. Le correzioni separano le istruzioni strutturate, usano il collegamento al pagamento, filtrano la risposta al cliente e serializzano vincolo e pulizia. Le prove PostgreSQL verificano la rilettura da un secondo pool, le copie storiche e la separazione fra tentativi. I test iniziali hanno anche evidenziato etichette alterate dall’avvertenza, poi separata dal nome del controllo.

Superati 300 test API mirati, schema PostgreSQL 18 rigenerato e verificato, migrazione locale, test Client e Admin, 103 test Client ripetuti dopo riallineamento a main, test domain e UI, TypeScript, lint dei file modificati e architettura. Il pilota locale ha superato i nove percorsi individuali e le due estensioni, con verifica dei testi distinti nella risposta HTTP rider. Le prove in locale non verificano il cron remoto, i fornitori reali, i dispositivi offline o la durata dei backup. La bozza informativa cliente è un documento esterno al repository.
