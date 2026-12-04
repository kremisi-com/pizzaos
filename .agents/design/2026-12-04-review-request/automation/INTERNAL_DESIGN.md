# Disegno interno

Documenti customer_engagement_documents: review-config per sede, review-customer per coppia sede/account. Documento account include richiesta pendente unica e cooldown. Advisory lock condiviso consenso/config, esclusivo account. Hook beforeCommit usa stessa connessione PostgreSQL e rileva transizioni prima/dopo; legge users.name senza fallback email, sede dal dato canonico. Admission con deadline 3 secondi, IDs derivati da hash sede/account/ordine; rollback elimina documento e run orfano termina dopo grace visibility.

Factory comune riusata con repository transazionale legato alla connessione del hook; in memoria per test indipendenti. Dispatch lock consenso e account, marker incerto e chiave tentativo persistiti prima SMTP. Finalizzazione stessa risorsa aggiorna cooldown/richiesta. Workflow attende prossimo timestamp restituito; errore tecnico riparte prossima mattina. Configurazione solo marketing, aggiorna revisioni esistenti. UTC conversion per data locale tramite Intl in iterazione; ora locale fissa 10 non ambigua nei cambi DST europei.

Checklist: permessi e conflitti, omission/null, transizione unica, consenso duplice, cooldown e contesa, link congelato, ritardi e DST, run stale/orfani, no provider nei lock, esiti incerti conservati.
