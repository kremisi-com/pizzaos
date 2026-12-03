# Transazioni PostgreSQL su risorse

Primitiva tecnica priva di regole commerciali PizzaOS. L'entry point [`index.ts`](index.ts) espone riferimenti, documenti JSON rigorosi, lettori, writer e transazioni con risorse esplicite shared/exclusive. Le letture sono coerenti e non bloccanti; le scritture acquisiscono risorse ordinate, proteggono versioni/no-op e condividono la transazione SQL con gli hook. Timeout, errore della callback o dell'hook annullano l'intera transazione. Nessun retry automatico della callback e nessun provider esterno.

Il proprietario del dominio dichiara gli invarianti e le risorse: lo [storage canonico di ordinazione](../entity-ordering-storage/README.md) adatta questa primitiva alle selezioni del servizio. Non aggiungere qui ordini, sedi, coupon, outbox o planner. Lo schema viene installato esplicitamente; aprire un repository non esegue migrazioni.

I contratti indipendenti verificano [atomicità, concorrenza e crash](../entity-transactions.contract.test.ts) e [risorse condivise/esclusive](../entity-resources-shared.contract.test.ts). La diagnostica è non autorevole e non riceve payload o credenziali.
