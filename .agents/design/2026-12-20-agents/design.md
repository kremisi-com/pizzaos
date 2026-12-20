# Agenti AI · monitoraggio

## Requisiti critici

Andrea consulta in /piattaforma/agenti nove profili, rispettive priorità, blocchi,
decisioni, obiettivi e cronologia. I dati sono fotografie datate, senza stato di
esecuzione simulato. Il primo rapporto riprende le attività P0 del foglio con ID,
titolo, stato, criteri, dipendenze e responsabilità proposte. Nessuna Issue creata.
Il coordinatore può richiedere analisi di sola lettura agli otto specialisti.
Nessun avvio dal pannello, modifica, pubblicazione automatica o schedulazione.

## Contratto e accettazione indipendente

Checkout API possiede GET /v1/pilot/restaurant-onboarding/platform/agents.
Solo sessione valida, superadmin corrente e identità esplicitamente autorizzata
(id e indirizzo normalizzato) insieme consentono la lettura. Non fidarsi di dati
del browser. Senza sessione, senza grant, con altra email, altro id o ruolo revocato
nessun rapporto, anche via URL diretto. La panoramica generale espone soltanto
la capacità. Nessun segreto o identificativo dell'account nel repository o nel rapporto.
Risposte private non memorizzabili. Nessun dato di pizzeria o demo come fallback.
Cambio di identità, errore e lettura tardiva non devono mostrare dati precedenti.
Distinguere elenco vuoto, accesso negato e fonte non disponibile.

## Persistenza e recupero

Migrazione additiva ripetibile, runtime con sola SELECT. Il proprietario del DB
predispone in transazione il lettore unico e il primo rapporto immutabile dopo
verifica di database, utente univoco e assenza di grant diverso. Scrittura di un
rapporto intero identificato dall'istante di acquisizione, nessuna patch o null.
Il conflitto non sovrascrive. Dopo esito incerto rileggere grant e contenuto prima
di decidere se ripetere. Snapshot successivi approvati separatamente in ordine
temporale, nessuna modifica dal browser. Leggere autorizzazione e rapporti insieme.
Provare ripetizione, permessi, casi negativi e isolamento dei dati in PostgreSQL.
