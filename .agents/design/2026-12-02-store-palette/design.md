# Palette client per sede

Approvato da Andrea: due colori, primario e secondario, nel Profilo admin accanto al logo. Varianti automatiche, contrasto, anteprima e ripristino PizzaOS. Admin e stati semantici conservano il tema. Configurazione autorevole del servizio, proiezione pubblica e tema client isolato per sede. Nessun DDL: snapshot JSONB esistente.

## Ownership
Dominio: StoreClientPalette e IndividualStore.clientPalette. Servizio: validazione, persistenza revisionata e proiezioni. Brand: derivazione pura e deterministica della palette. Admin: editor nel Profilo con autosalvataggio esistente. Client: applicazione della palette della sede su tutte le route operative e accesso storefront, navigazione e portali inclusi; demo e origine generica senza sede restano PizzaOS.
