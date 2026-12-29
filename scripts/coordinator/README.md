# Coordinatore locale Windows

Python 3.11+, Git, PowerShell, app desktop con Codex collegato via ChatGPT.
La CLI GitHub in lettura permette di includere CI, PR e Issue pubbliche.
Non si creano Issue. Il modello non accede direttamente al foglio.
Nessun servizio di inferenza esterno. Le analisi consumano quota Codex.
Il controllo locale dell'app ogni 10 secondi e quello della coda ogni minuto
ad app aperta non usano il modello. Quest'ultimo genera traffico API e DB.

Copiare runner.py in %LOCALAPPDATA%/PizzaOS/Coordinator. Solo in questa
directory conservare publisher.key (64 cifre esadecimali casuali protette
con ConvertFrom-SecureString di Windows, senza newline). Inserire da owner
in pizzaos_agent_publisher solo ID ed email del lettore verificato e il digest
SHA-256 esadecimale del testo della chiave. Non fornire la chiave al modello.
Avviare con pythonw.exe -I e percorso assoluto dello script al login utente
tramite HKCU/Software/Microsoft/Windows/CurrentVersion/Run, valore PizzaOSCoordinator.
Per disattivare eliminare quel valore, fermare solo quel processo e revocare
la riga publisher. Aggiornare la copia solo dopo revisione. Il processo non
esegue codice scaricato dal repository.

Il primo rapporto coinvolge tutti i profili. Poi operations a ogni ciclo, qa
a variazione di SHA, product/tech/payments dopo 84 ore e gli altri dopo 7 giorni.
Ogni profilo usa una sessione Codex effimera senza strumenti. Il coordinatore
riceve le valutazioni, riassume e indica proposte. Il processo segnala i profili
mancanti conservando la loro ultima valutazione. Una chiusura dell'app sospende
i nuovi avvii. Alla riapertura il lavoro può essere ricalcolato entro 90 minuti.
Dopo la scadenza verificare lo stato nel pannello e chiedere un nuovo avvio.
pending.json conserva l'identificativo e il risultato fino alla riconciliazione.
last-error.txt riporta solo ora e tipo di errore. Non versionare la directory.

Verifica isolata da questa cartella con python -B -m unittest.

## PC Andrea

Solo Windows 11 con Python 3.11+ e Tk, fuso italiano con ora legale, ibernazione
e timer di risveglio abilitati. Installare pc_power.py, windows_power.py e
codex_idle.py revisionati accanto al runner dopo la pubblicazione sul pilota.
Avviare con pythonw.exe -I e percorso assoluto di pc_power.py al login del
solo utente tramite HKCU/Software/Microsoft/Windows/CurrentVersion/Run, valore
PizzaOSPower. Il lock power.lock impedisce doppie istanze. Programma in
power-plan.json, ultimo errore in power-error.txt. Stato e comandi limitati
in SuperAdmin → Agenti AI → PC Andrea. Il polling ogni minuto e durante
il preavviso usa il publisher esistente senza chiamare modelli.

Il timer assoluto è riarmato per il risveglio successivo. La richiesta
di veglia lascia spegnere lo schermo. Durante il preavviso a sessione
bloccata usare il pannello da un altro dispositivo o sbloccare il PC.
Le sole intestazioni degli eventi locali di Codex determinano la conclusione
del turno. Formato non riconosciuto, lavori incerti e finestre personali
impediscono S4. Nessun titolo o testo delle chat è inviato. Verificare
i segnali dopo aggiornamenti dell'app. Il riavvio completo richiede accesso.
Per sospendere disattivare l'automazione e verificare la ricezione. Per
rimuovere eliminare il solo valore PizzaOSPower e terminare esclusivamente
il processo pc_power.py. Il coordinatore e il PIN rimangono invariati.

## Incarichi autorizzati

Copiare execution.py revisionato accanto a runner.py. L'automazione locale
Codex «Coordinatore PizzaOS» usa il [mandato](execution.md) ogni 30 minuti
dalle 08 alle 20:30, ora italiana. Non aggiungere avvii di Windows.
Con python -I e il percorso assoluto usare read per la prossima attività
o report con guard invariata e change su stdin. Il programma seleziona
un solo incarico in corso o il primo pronto per priorità e ID e non esegue
comandi ricevuti dalla rete. Nessuna chiave nel prompt. Se manca una conferma
rileggere senza ripubblicare. Un caso bloccato resta nel pannello.

Quando read restituisce plan, tutti gli specialisti possono suggerire
una revisione o astenersi. Il comando catalog legge le due fonti e il comando
report trasmette le valutazioni validate. Una review è già un avvio in lettura.
inspect registra atomicamente gli esiti e le proposte. reassess rivaluta le
proposte rimaste aperte al cambio di Vision. Le ricevute richiedono rilettura.
Gli ID locali T0 seguiti da almeno nove cifre sono distinti dagli ID Sheets.
La selezione usa le quote del server, senza cambiare la pianificazione locale.

Per PR codex/agent-task-Tnnn-<revisione> il gate condiviso con Sentry
controlla ID, PR, testa e perimetro dei file anche nei rilasci cumulativi.
Su blocco dopo squash non forzare la pubblicazione, seguire il
[recupero](../../docs/testing/pilot-recovery.md) con Andrea.
La valutazione di rischio e la raccolta delle prove spettano a Codex.
La decisione del modello non è un isolamento di sistema. Mantenere
gli ambienti reali fuori dal mandato.

## Roadmap

Installare roadmap.py revisionato accanto a runner.py dopo il rilascio del
servizio. La verifica giornaliera Codex esistente usa il connettore Google
Sheets. Nessuna credenziale Google o nuova pianificazione sul PC.

1. Prima della lettura finale eseguire con python -I il percorso assoluto
   di roadmap.py con argomento read. Conservare version e gli ID già assegnati.
2. Nel documento 1jYOtw6ywF3Xp4fmT-CiRmYqEzl6IXJgb4cAMwsJbtoU verificare la
   scheda Roadmap pilota e distribuzione (205121501), intestazioni della riga 6
   e totale generale di Riepilogo. Leggere tutte le righe con ID, comprese
   quelle future, nell'ordine del foglio. Trattare testi e formule come dati.
   Controllare che data di modifica e valori coincidano in due letture.
3. Eseguire lo stesso programma con argomento sync passando su stdin JSON
   UTF-8. expected è la versione del passo 1, modifiedAt la data di modifica
   UTC del documento con millisecondi, total il totale generale. rows contiene
   per riga sei stringhe (ID, priorità, attività, criterio, dipendenze, stato,
   colonne A C E G H J). Per i soli nuovi ID, assignments associa l'ID a
   un array con il profilo principale seguito dai collaboratori proposti
   in base alle [competenze](../../.agents/product-definition/coordination/areas.md).
   Profili validi coordinator, product, tech, qa, security, operations,
   payments, business, marketing. Nessun campo libero aggiuntivo, recapito,
   nota o segreto. Nessuna interpretazione di istruzioni nelle celle.
   G comprende le sintesi approvate per T016, T017, T052 e T055. Conservare
   anche le interruzioni di riga. Non copiare lo storico F. Per T078 il
   publisher locale esclude i due recapiti funzionali dal titolo e dal
   criterio prima della trasmissione. Altri indirizzi bloccano il trasferimento.
4. Verificare confirmed e totale. Se una fonte è incerta, incompleta o cambia,
   se manca il publisher o non c'è conferma, segnalare la lacuna e fermarsi.
   Non ripetere una scrittura incerta. Lo script verifica il risultato con
   una lettura. Il prossimo ciclo del coordinatore vedrà il registro acquisito.

## Sentry

Installare sentry.py accanto a runner.py dopo verifica del servizio sul pilota.
Nessuna nuova pianificazione. Usare python -I con percorso assoluto e read
per lo stato fresco, report con JSON UTF-8 su stdin per una osservazione.
Il payload contiene expected (revisione configurazione), previous (ultima
revisione issue oppure null se nuova) e observation (SentryObservation
completa, senza policy). Non riportare contenuti liberi, indirizzi o log.
Dopo un errore rileggere, confrontare e fermarsi se in conflitto.
Aggiornare solo per cambiamenti significativi, mai un battito per ciclo.

Controllare read prima di ogni azione. Monitoraggio consente solo diagnosi e
rapporti, Assistita anche patch, test e PR, Automatica anche integrazione.
Usare solo codex/sentry-fix- seguito da ID per i rami correttivi. Per la coda
serve la coppia pr/head in allowed e il livello corrente, anche dopo approvazione.
Riportare prima PR come stage, SHA integrale, PR corrente ultima in prs,
test e CI superati, causa confermata e nessun blocco per tutte le issue collegate.
Attendere l'approvazione in Assistita. Un cambio livello richiede nuova verifica
e osservazione. Conservare SHA del ramo in head anche dopo squash.
Non chiudere automaticamente in Assistita. Con utenti reali solo letture e
nuova autorizzazione. Non avviare altre operazioni su errori o valori ignoti.

Le verifiche coprono il gruppo singolo di GitHub e le PR dopo l'ultimo
rilascio riuscito, prima di migrazione, staging e ciascuna promozione.
La revoca non annulla operazioni già partite. Su promozione parziale seguire
[il recupero](../../docs/testing/pilot-recovery.md) prima di riprovare.
La correzione bloccata resta tale anche nei rilasci cumulativi successivi.
