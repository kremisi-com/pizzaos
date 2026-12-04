# Contratti di verifica

Usare [contratti pubblici](../automation/CONTRACT_DESIGN.md), CustomerMarketingApi nel browser e CustomerEngagementService/CustomerCouponGateway nei test backend. Nessuna API produzione per forzare l'orologio o eseguire campagne. Provider iniettati distinguono sent/rejected/uncertain, repository di test espongono solo lo stesso contratto pubblico. PostgreSQL limitato al database locale pizzaos_individual_test con schema casuale eliminato in teardown. Il riesame registra fallimenti intermedi e nuovi controlli necessari; non riscrive prove storiche come attuali.
