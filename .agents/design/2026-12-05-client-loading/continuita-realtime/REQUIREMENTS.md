# Requisiti osservabili: continuità e realtime

R1. Menu→carrello→checkout→back nella stessa identità/sede e generazione valida riusa i dati già letti. Un solo cambio pathname non rilegge catalogo/sedi. I controlli autorevoli delle azioni restano necessari.

R2. Un segnale `orders` non rilegge catalogo senza motivo pertinente; un segnale catalogo aggiorna la sede corretta e invalida il preventivo solo secondo i termini correnti. Una revisione duplicata non aggiunge richieste.

R3. Invalidazione durante una lettura: il suo completamento non può rendere fresca la generazione successiva. Dopo un burst segue una riconciliazione sufficiente, senza un refetch per ogni consumer.

R4. Dopo cambio sede A→B o account X→Y, completamento tardivo A/X non appare in B/Y. Logout, 401/403 e revoca rimuovono dati protetti impropri; retry vecchi e unmount non cambiano la selezione corrente.

R5. Focus, reconnect, storage e transizioni gruppo riconciliano contesto/sessione senza affidarsi ai marker come autorizzazione e senza perdere draft/note. Una connessione non attiva non rende automaticamente freschi gli snapshot.

R6. Conservare individuale/condiviso/modifica ordine, trasferimenti idempotenti, quote, contributi pagati, promozioni congelate, tentativi e payload originali. Se un pagamento può essere stato committato, riconciliare prima di retry. Realtime durante carta/3DS non smonta i campi sicuri.

R7. Il riuso non introduce dati sensibili nello storage browser né polling operativo/SSE. Accesso, prezzi, riserve e pagamenti rimangono verificati dal servizio.

Accettazione: test con risposte invertite e invalidazione a metà fetch; due schede con transizione gruppo; perdita di risposta economica senza duplicati; burst/reconnect con conteggi e snapshot finale corretti.
