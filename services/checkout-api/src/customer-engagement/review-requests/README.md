# Richiesta recensione Google

Sottomodulo di `customer-engagement`: configurazione per sede, richiesta dopo completamento e limite cliente/sede di 180 giorni. Entry point `index.ts`; contratti cliente in `@pizzaos/domain`. Il testo fisso e il comportamento approvato sono nella [specifica corrente](../../../../../.agents/product-definition/flows/customer-profile.md).

`createReviewRequestOrderHook` partecipa al `beforeCommit` del repository autorevole condiviso da admin e rider. Rileva soltanto transizioni effettive verso `completed`, legge la configurazione sotto lock condiviso e usa la stessa connessione per consenso, prenotazione cliente/sede e ammissione Workflow. Non recupera ordini storici. Documenti `review-config` e `review-customer` riusano la tabella e la migrazione marketing esistenti: nessun DDL all'avvio.

L'invio è previsto nel minuto dell'orario recensione configurato (inizialmente 10:00) del giorno locale successivo, rispettando DST. Una ripresa dopo quel minuto riprogramma allo stesso orario del giorno seguente. Configurazione orario e beneficio opzionale sono congelati alla programmazione. Il Workflow conserva soltanto sede, ID opaco richiesta e orario. Duplicati e run superati non avviano altri invii. La disattivazione ferma soltanto nuove programmazioni; link e nomi sono congelati alla creazione.

Il claim ricontrolla il consenso email sotto lock; una revoca precedente lo impedisce, una successiva non ritira una richiesta già ammessa al provider. SMTP e controlli disponibilità restano fuori dai lock. Rifiuto certo o provider non disponibile riprogrammano la prossima mattina; un esito incerto consente soltanto riconciliazione e mantiene il blocco cliente/sede. La conferma di successo aggiorna cooldown e richiesta nella stessa transazione. Il mittente e le restrizioni test sono quelli marketing; nessun fallback push.

L'editor admin usa il lifecycle di autosalvataggio esistente. Omissione conserva; null elimina il link soltanto se l'automazione risulta disattivata. Permessi operatore e precondizioni vengono verificati nel commit della configurazione. Il canale cliente mantiene il consenso indipendente da privacy generica e push.

Verifiche locali e prove con provider reali restano distinte: una richiesta SMTP accettata non prova che il cliente abbia letto il messaggio o lasciato una recensione.

Il coupon opzionale usa `assignAutomatic` con chiave stabile della richiesta e condizioni correnti del modello all’assegnazione; una risposta persa viene recuperata nella fase assegnazione prima del claim provider. Modello invalido: recensione senza coupon. Beneficio già disponibile senza richiedere recensione, condizioni e scadenza nel blocco separato del messaggio. [Regole](../../../../../.agents/product-definition/flows/customer-profile.md#coupon-automatici-per-inattività-e-dopo-ordine).
