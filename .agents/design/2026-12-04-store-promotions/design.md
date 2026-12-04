# Promozioni attivabili della sede

Approvato da Andrea in chat il 4 dicembre 2026. Due tipi: prodotto singolo e Menu/Box del catalogo, anche da categorie nascoste. Nessun rilevamento automatico delle offerte e nessun nuovo configuratore. Le categorie restano gestite dal Menu.

Admin: elenco, bozza autosalvata, pubblicazione esplicita, sospensione, duplicazione, ordine home, contenuto, immagine/ritaglio, collegamento prodotto e condizioni. Anteprima mobile banner/dettaglio. Foto caricabile o generabile con il lifecycle AI menu e applicazione esplicita. Home: zero/una/più offerte, caption due righe con ellissi; pallini a sinistra e link sempre visibile a destra sulla stessa riga.

Attivazione esplicita dal dettaglio con configuratore esistente, una unità per attivazione, sempre ripetibile. Il servizio conferma una copia delle condizioni economiche fino all'invio dell'ordine, senza scadenza né prenotazione scorte; modificare le scelte ammesse conserva i termini. Nuove unità richiedono nuove attivazioni. Identità e appartenenza verificabili dal servizio, anche ospite/gruppo. Quote pagate immutabili.

Prezzo totale, sconto percentuale o fisso sui soli prezzi base; extra/supplementi esclusi. Segue abbonamento, coupon, premio, flessibilità, senza consegna né valori negativi. I prezzi originali e il beneficio rimangono distinguibili nello snapshot ordine. Pubblicazione menu che invalida riferimenti: riepilogo nella conferma e sospensione atomica delle offerte coinvolte, senza eliminare attivazioni.

Contratti in @pizzaos/domain; persistenza, provider, prezzi e permessi nel checkout service; UI e adapter nelle app. Nessun import fra app. Nessun seed delle offerte simulate, nuovo nome commerciale o deploy implicito.

L'attivazione richiede le revisioni attese del pubblicato e delle condizioni commerciali mostrate. I retry già commessi si recuperano prima di tali controlli, anche dopo login ospite. Il pubblicato ha una revisione distinta dalle bozze. Un pagamento incerto tiene impegnata l'attivazione; annullamento definitivo prima dell'invio la libera, preservando i termini. Dopo invio resta consumata. Le alternative con variazioni negative conservano validità e lo sconto dichiarato non supera il beneficio reale. Lo schedule pubblico espone solo la prossima transizione e l'orario server per rilettura singola senza polling.

## Stato
Implementazione completata e verificata localmente. [Riesame, comandi ed evidenze](REVIEW.md). Nessun rilascio o chiamata AI/pagamento reale attestato da questo incremento.
