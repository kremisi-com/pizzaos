# Diritti cliente

Le route operative GET e POST /v1/pilot/customer-privacy richiedono l’account corrente. La lettura usa expectedCustomerId e uno snapshot coerente. La scrittura usa PrivacyIntent di @pizzaos/domain. La chiave UUID è associata all'identità e all'ambito. Due intenzioni equivalenti ancora aperte condividono la ricevuta e conservano le chiavi per il replay. I comandi per la coda /v1/pilot/restaurant-onboarding/platform/privacy richiedono un SuperAdmin configurato. La chiusura manuale riguarda solo l’assistenza.

La migrazione esplicita crea customer_privacy_requests. Il controllo canonico serializza il comando con i writer degli ordini. La disdetta usa lo stesso marker del servizio card e ammette il job durevole nel commit. Un esito incerto del provider conserva la pratica. L’eliminazione fisica usa la manutenzione tecnica periodica con --apply. La simulazione non elabora le pratiche. Le richieste aperte impediscono il reset dei dati di sviluppo. Le ricevute restano collegate all’account fino alla sua cancellazione per evitare replay sui nuovi dati.

[Flusso e casi limite](../../../../.agents/product-definition/flows/customer-privacy-rights.md). Verifica con PostgreSQL 18 locale pizzaos_individual_test e ammissione simulata. Nessun provider richiesto.
