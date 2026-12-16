# Integrazioni della piattaforma

Owner delle policy persistenti e dei comandi superadmin GET/PATCH `/v1/pilot/platform/integrations`. Contratti pubblici in `@pizzaos/domain`; console distinta dalle integrazioni della sede. `createPlatformIntegrations` riceve definizioni estendibili e ambiente immutabile. Configurazione/audit atomici, expected/value per campo e ledger delle nuove operazioni Stripe ammesse; recuperi, cancellazioni e rimborsi mantengono il contesto.

`configuration.ts` deriva requisiti non segreti e default; `providers.ts` applica policy a ordini, piani e mance. Email operative/marketing controllano il destinatario prima del dispatch; accesso email indipendente. Nessun provider di fatturazione già integrato. [Regole e casi limite](../../../../.agents/product-definition/flows/platform-integrations.md).

Prove indipendenti: `acceptance.test.ts`, test console e contratti runtime/onboarding. `CHECKOUT_ACCEPTANCE_DATABASE_URL` deve indicare PostgreSQL locale con schemi isolati; non usare il database remoto.

L'ammissione usa un pool policy separato, limitato a due connessioni con timeout di connessione di quattro secondi: i flussi onboarding possono già detenere una connessione operativa e non devono esaurire il proprio pool mentre attendono la policy. Entrambi i pool vengono chiusi dal runtime. I destinatari telefonici di collaudo devono essere già in formato internazionale canonico, con `+` e senza spazi; i valori non canonici vengono rifiutati, senza mutare precondizioni o salvare configurazioni non utilizzabili.

Meta WhatsApp (`meta_whatsapp`) e Twilio SMS (`twilio_sms`) hanno modalità, allowlist e budget indipendenti; scoperta dei canali tramite disponibilità server, destinatario ricontrollato prima degli effetti. I limiti di verifica conteggiano entrambi i canali. La migrazione conserva le vecchie impostazioni telefoniche ma crea le nuove modalità disattivate. [Incremento](../../../../.agents/design/2026-12-11-meta-phone-verification/design.md).

Le schede per sede sono limitate ai due provider telefonici. GET restituisce per ciascuna store e phoneProvider. PATCH /v1/pilot/platform/integrations?id=… indirizza una singola scheda tramite ID opaco, validato anche contro le sedi esistenti. La modalità live richiede produzione. Sandbox in produzione richiede risorse server dedicate. L’assenza di una configurazione di sede equivale a disattivato. La policy globale regola gli invii dal profilo.
