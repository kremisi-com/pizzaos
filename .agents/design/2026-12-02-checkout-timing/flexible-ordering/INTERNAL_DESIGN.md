# Implementazione

Estendere i copier/validator client e servizio con flexibleSlotId. La coppia viene validata usando finestre canoniche ordinate; estremi contigui, data/fuso coerenti. Cercare capacità prima nel primo slot, poi nel secondo; riservare un solo posto nella finestra assegnata. Confrontare fingerprint dopo pricing definitivo.

Separare applicazione sconto flessibile dal prezzo base: quoteIn calcola il lordo; i percorsi quote/checkout applicano promozioni e poi sconto con allocazione proporzionale intera. Il gruppo tratta solo le righe non bloccate prima di reintegrare il prepagato. Non riapplicare sulle aggiunte.

Checklist: validazione, capacità, sconto netto, allocazione, gruppo, fingerprint, retry, draft, riepilogo, regressioni.
