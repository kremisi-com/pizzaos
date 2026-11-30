# Bonifica effettiva del pilota test

Eseguita il 30 novembre 2026 sul progetto Neon pizzaos, branch test br-tiny-art-baqa23dy, database pizzaos_test. Configurazione locale temporanea ignorata eliminata al termine; nessuna credenziale nel repository.

- Anteprima: quattro gruppi open della sede verifica-online, un partecipante ciascuno, nessuna operazione economica né checkout congelato.
- Applicazione tramite il servizio in modalità unpaidOnly: quattro gruppi cancelled, zero pagamenti/rimborsi necessari. [Report](report.json).
- Lettura SQL successiva: zero gruppi open/closed, quattro cancelled, zero riserve di gruppo.
- Nuova anteprima: groups vuoto. Storico economico e ordini inviati non cancellati.

Questa operazione sui dati test non attesta la pubblicazione della nuova applicazione o una prova online del nuovo flusso. Il connettore Vercel non ha restituito il backend; Neon ha fornito l’accesso al database test già individuato dalla documentazione. Nessuna chiave Stripe creata, ruotata o recuperata.
