# Mappa per il coordinamento

Usa gli ID dell'[inventario](../flow-inventory.md) per risalire alle specifiche
e ai moduli. La stessa dipendenza può interessare più aree. Riportala una sola volta.

| Area | Flussi | Dipendenza da controllare |
|---|---|---|
| Esperienza cliente | F01 F07 F09 F11 F16 F17 F25 | Accesso, indirizzo e prezzi al checkout |
| Gestione pizzeria | F02 F03 F04 F05 F06 | Ruoli, disponibilità e pubblicazione |
| Operatività | F08 F12 F13 F14 F15 | Capacità e presa in carico fino alla chiusura |
| Piattaforma SaaS | F03 F20 F26 | Isolamento, canone e apertura |
| Pagamenti e fatturazione | F11 F13 F20 F28 | Metodi abilitati e riconciliazione |
| Marketing e fidelizzazione | F10 F18 | Consensi e recapito |
| Analytics | F19 | Dati degli ordini e ambito sede |
| Integrazioni e AI | F15 F19 F22 | Provider, telefono, MCP e canali esterni |
| Infrastruttura | F23 F24 | [Ambienti](../architecture/pilot-deployment.md), backup e allarmi |
| Qualità e sicurezza | F01 F02 F23 F24 | Isolamento, privacy e recupero |
| Landing e acquisizione | F21 F27 | Promesse pubbliche e limiti della demo |
| Business e strategia | F20 F21 F26 F27 | Offerta e attivazione effettiva |
