# Vision e roadmap autonoma del pilota

## Requisiti e accettazione indipendente

Critico per autorizzazioni, concorrenza e rilascio. Solo Andrea, SuperAdmin
abilitato del pilota, modifica obiettivi, priorità, vincoli e quote. Vision
iniziale da coordination/objectives.md. Il testo orienta il lavoro senza mai
conferire permessi. Nessun cambiamento ai 77 incarichi del foglio o a Sentry.
Ogni specialista può motivare una revisione o astenersi. Il coordinatore sceglie
sulla base di Vision e cambiamenti recenti. Una revisione esplorativa in lettura
può generare da zero a tre proposte inizialmente, mai avviare altre revisioni.
Una valutazione indipendente verifica prove, criterio, obiettivo e assenza di
duplicati nelle due fonti. Solo grafica locale senza nuovi testi o logica,
test aggiuntivi, documentazione tecnica e pulizia locale con prove di equivalenza
sono automatizzabili. Le altre modifiche ordinarie richiedono Andrea. Vietati
produzione, credenziali, permessi, dati sensibili, incassi, invii, costi e propri
controlli. Rischio critico o incerto resta bloccato anche se richiesto manualmente.

- Due avvii all'ultimo posto danno un solo addebito. Limiti iniziali 16 totali,
  4 revisioni e 12 interventi manuali o automatici. Giorno di Roma, 08 incluse
  e 21 escluse, ogni 30 minuti. Mai due esecutori anche oltre mezzanotte.
- Una proposta modificata, rinviata, rifiutata, revocata, una pausa o una nuova
  Vision prevalgono su risposte tardive. La rivalutazione non ripristina revoche.
- Due salvataggi incompatibili non si sovrascrivono. Una risposta persa richiede
  lettura della ricevuta e dello stato corrente prima di ulteriori azioni.
- Una proposta duplicata, prove mancanti, una PR fuori categoria o uno SHA diverso
  non superano i controlli. Verifica separata di CI, revisione, coda, squash,
  rilascio sul pilota e percorso online. Non annullare effetti già iniziati.

## Contratto e disegno

Checkout API possiede lo stato. GET/POST /platform/agents/execution solo tramite
il lettore SuperAdmin esistente. Comandi vision e limits sostituiscono il solo
blocco indicato con expected della sua revisione. Le decisioni sulla singola
proposta usano la sua revisione e quella della Vision. Nessun campo nullo,
omissione non modifica altri blocchi. Ordine delle chiavi irrilevante.
MCP privato agents_execution per proposte e valutazioni, mai per comandi owner.
Lettura, verifica grant, precondizioni, quote ed eventi correlati in un'unica
transazione sul registro append-only esistente. UUID univoco. La UI preserva
la bozza e la precondizione originale durante refresh e conflitti, scarta risposte
tardive, nasconde lo stato senza permesso. Verifiche aggiuntive sulla PR reale
in coda e nel rilascio. Il giudizio semantico resta affidato a specialisti e
revisore, con controlli deterministici indipendenti sul perimetro.

## Verifiche indipendenti e limiti

Le nuove attività hanno ID T0 con nove o più cifre ulteriori, fuori dal dominio
del foglio. La tabella esistente conserva eventi di pianificazione e di esecuzione.
Le proposte autorizzate passano dai medesimi permessi di PR. Verifica e
pubblicazione controllano categorie derivate dalla patch GitHub completa.
Nella prima fase sono ammesse al più dieci modifiche di file per intervento
automatico, entro i percorsi previsti in scripts/sentry-gate.mjs. Grafica solo
CSS module locale, Test solo nuovi file, Documentazione solo Markdown tecnico,
Pulizia del codice limitata a una rinomina di binding locale in un componente
TSX con nuovo test e verifica di equivalenza. Il controllo statico non dimostra
l'equivalenza. Giudizio e prove indipendenti restano obbligatori. Le altre
modifiche ordinarie richiedono approvazione separata. Il publisher privato
attesta le valutazioni e la revisione, non esistono identità crittografiche
separate per i singoli specialisti. Nessun cambiamento ai privilegi cloud.

L'accettazione indipendente ha richiesto precondizioni concorrenti, duplicati
temporanei, astensioni, visione superata e blocchi persistenti. Le revisioni
hanno rilevato un caso di rinnovo dopo duplicato temporaneo, un rinvio dopo
blocco, un controllo file troppo permissivo e riconciliazione dopo revoca.
Prove locali in planning.test.ts, agent-runs.contract.test.ts, execution.test.tsx,
test_execution.py e sentry-gate.test.mjs. Il ciclo giornaliero reale si osserva
dopo il rilascio. Nessuna prova sintetica nel registro online.
