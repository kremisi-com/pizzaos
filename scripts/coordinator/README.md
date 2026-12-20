# Coordinatore locale Windows

Python 3.11+, Git, PowerShell, app desktop con Codex collegato via ChatGPT.
La CLI GitHub in lettura permette di includere CI, PR e Issue pubbliche.
Non si creano Issue. I dati del foglio non sono disponibili a questo processo.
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
