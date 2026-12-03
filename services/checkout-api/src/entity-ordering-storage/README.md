# Storage canonico dell'ordinazione

Il [punto zero test](../../data-zero.md) è una manutenzione amministrativa esplicita: rigenera entità, fonte congelata e proiezioni dai soli dati approvati da conservare. Non passa dal writer ordinario e non espone una nuova API applicativa.

Questo modulo possiede il caricamento selettivo e la persistenza PostgreSQL delle entità di ordinazione. L'ingresso pubblico del servizio è [`entity-ordering-repository.ts`](../entity-ordering-repository.ts); i chiamanti usano [`OrderingSelection` e `OrderingContext`](../ordering-selection.ts), senza importare questi interni. Le regole commerciali restano ai servizi ordini, gruppi e promozioni; l'adapter protegge le risorse che tali regole richiedono e rifiuta contesti incompleti.

Ordini, quote, partecipanti, ingredienti e outbox conservano ID propri e snapshot JSON economici locali. Indici, ledger e riepiloghi di riserva/capacità/benefici sono aggiornati nello stesso commit; non sono un secondo writer indipendente. Un'operazione non deduce che un'entità non esista soltanto perché non è stata caricata. Non ricostruire lo stato globale nei percorsi ordinari.

Le transazioni di scrittura acquisiscono risorse ordinate e controllo storage condiviso, rileggono e verificano il piano prima della callback, poi persistono solo le differenze locali. L'ammissione del lavoro durevole precede il commit; revisioni/grant e outbox sono atomici con il dato canonico. Nessuna chiamata Stripe, SMTP o push viene eseguita sotto questi lock. Gli observer ricevono soltanto fasi, durate e conteggi aggregati e non possono alterare l'esito.

Schema, import/confronto, controllo pausa/attivazione e materializzazione amministrativa appartengono allo stesso owner e hanno ingressi separati dal traffico ordinario. La fonte congelata e il manifest sono prove di conversione; non vengono ripristinati per eseguire le mutazioni. [Procedura operativa e recupero](../../entity-storage-cutover.md). [Contratti indipendenti](../entity-ordering.contract.test.ts), [conversione](../entity-ordering-conversion.contract.test.ts), [ciclo pausa/rollback](../entity-ordering-lifecycle.contract.test.ts).
