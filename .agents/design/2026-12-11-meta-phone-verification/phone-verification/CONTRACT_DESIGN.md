# Contratto pubblico

`PhoneVerificationApi.start/get/check` conserva input e output attuali; `PhoneVerificationStatus` aggiunge `superseded` terminale. Nessun identificativo provider o digest viene esposto. `availableChannels` / `phoneVerificationChannels` riflettono i canali configurati e abilitati sul server.

Creazione: sessione cliente, candidato valido, expectedPhone corrispondente al contatto corrente, disponibilità canale e limiti. Unità atomica: precondizioni, riserva budget, sostituzione delle prove precedenti e nuova richiesta. L'invio esterno segue il commit senza lock SQL.

Controllo: proprietà cliente, ambiente, prova corrente non consumata, scadenza, limite e baseline. Il confronto OTP WhatsApp e approvazione sono atomici. Una risposta Twilio successiva a una sostituzione non approva la prova.

Consumo: stessa transazione del profilo/contatto con lock account; conferma prova corrente, numero, expectedPhone, scadenza e uso singolo. Ogni fallimento annulla l'intero salvataggio.

Configurazione: integrazioni `meta_whatsapp` e `twilio_sms`, patch expected/value esistente, omissione conserva, null rifiutato, audit atomico. Entrambe richiedono budget/costo/limite e destinatari in collaudo; nessuna patch configura segreti.

Errori esistenti: unauthorized/forbidden, invalid_input, revision_conflict, service_unavailable. `superseded` indica una prova sostituita; la UI conserva il numero e richiede una nuova verifica.
