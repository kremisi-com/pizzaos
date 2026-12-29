# Informative clienti

I due Markdown sono i sorgenti dei PDF in [public/privacy](../public/privacy). Il testo di ogni paragrafo va su una riga, separata dalla successiva da una riga vuota. Un titolo di primo livello apre una pagina e genera un segnalibro. Quelli di secondo livello separano le sezioni. Il generatore incorpora i caratteri del client, aggiunge i collegamenti ai recapiti noti e rifiuta testo oltre il margine.

Dalla radice del repository, con Python 3.14 in un ambiente isolato e le versioni provate, eseguire in ordine i comandi seguenti.

```sh
python -m pip install reportlab==5.1.3 pypdf==7.0.1
python apps/client/privacy/generate.py
python apps/client/privacy/generate.py --check
python apps/client/privacy/test_notices.py
```

Per una verifica senza scrittura omettere il comando di generazione senza opzioni. Il confronto dei byte dipende anche dalle versioni di Python e di zlib. Il test indipendente estrae invece il testo dei file pubblici e controlla titolari, pagine, diritti, segnalibri e recapiti. Prima di pubblicare esaminare visivamente tutte le pagine. Nessuna dipendenza Python nel client a runtime.

Il [flusso T016](../../../.agents/product-definition/flows/t016-testi-clienti.md) distingue il contenuto concordato dalle verifiche tecniche e operative necessarie prima dell’apertura.
