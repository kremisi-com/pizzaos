# Requisiti osservabili: misurazione

R1. Per ogni scenario principale raccogliere almeno 20 campioni comparabili, versione/working tree, modalità, dispositivo, rete, fixture e stato iniziale. Freddo e caldo hanno statistiche separate.

R2. Dato un ingresso con contesto sospeso, il rapporto distingue tempo della shell e attesa del contesto da catalogo e rendering. Dato un ritorno caldo, il rapporto conta le richieste successive al click e il tempo fino al contenuto utilizzabile.

R3. Le misure distinguono bootstrap server, rete/proxy, attese client e lavoro di rendering. Una durata DB è dichiarata solo se misurata nel servizio; in assenza è «non misurata».

R4. Ogni richiesta dati ha tipo risorsa, chiave sanitizzata, causa, esito e durata; sottoscrizioni/rinnovi sono separati. Esempio: due letture catalogo dalla schermata e dal tema risultano due richieste, non un singolo caricamento logico.

R5. Il rapporto riporta mediana/p95 e conteggi, include errori e richieste annullate, non contiene dati personali, token o payload economici. Nessun contatto col pilota o mutazione online è implicito.

R6. I test possono sospendere separatamente sessione, sedi, contesto, catalogo, storico e contatto. L'osservazione delle attese non cambia draft, scelta sede, permessi o pagamento.

Accettazione: baseline ripetibile e matrice scenario→misura; non basta una schermata del loader o un singolo tempo totale.
