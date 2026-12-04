# Coupon personali, comunicazioni e campagne

Il modulo possiede preferenze promozionali per cliente/sede, directory autorizzata, campagne manuali e compleanno. Le interfacce pubbliche sono `CustomerEngagementApi` e `CustomerMarketingApi` in `@pizzaos/domain`; composizione e provider restano server-side.

Ogni preferenza è una risorsa autonoma con expected/value; ogni bozza campagna ha revisione e ogni nuova creazione una chiave requestId. Il repository usa righe PostgreSQL per singola risorsa, con lock mirati e lookup JSONB indicizzati; non salva uno snapshot globale del sistema. Le consegne e i claim appartengono alla rispettiva campagna, mentre il registro degli esiti provider è separato e idempotente. Il servizio non esegue invii dentro i lock della campagna. Le modifiche pubblicano revisioni private della sede e dell'account nella stessa transazione.

Le scritture operatore passano una guardia trusted al repository: prima di bloccare la campagna, PostgreSQL acquisisce `ordering-access` della sede in shared e ricontrolla il ruolo nella stessa transazione del salvataggio/conferma. La composizione fornisce `superadminEmails`; non basta una precedente lettura autorizzata. I claim acquisiscono anche il lock shared della preferenza cliente/sede e ricontrollano il canale nella stessa transazione. Una revoca precedente al commit impedisce l'invio; il commit del claim è il confine di ammissione. Le revoche successive valgono per i claim futuri: il provider lavora senza lock e può finalizzare l'esito reale di un messaggio già ammesso anche se l'operatore perde nel frattempo il ruolo. La guardia non è richiesta alle preferenze del proprio account né alle finalizzazioni provider.

La directory include solo account con un ordine, un piano o un canale attivo per la sede. I coupon pubblici compaiono solo se esplicitamente pubblicizzati; gli altri codici restano utilizzabili da chi li conosce. L'assegnazione crea un coupon personale con condizioni congelate, codice e ID deterministici per richiesta, destinatario vincolato e nessuna modifica al modello pubblico. L'operazione passa dalla transazione del servizio promozioni; i normali controlli del checkout impediscono l'uso da un altro account. La lista cliente usa contatori autorevoli e mostra condizioni e disponibilità. Il client offre soltanto Copia codice.

Campagne manuali: bozza, anteprima, conferma immediata o programmata e destinatari tutti/selezionati. Email prima di push, un canale per cliente. Preferenze rilette al dispatch. Solo un rifiuto certo consente fallback; un timeout resta incerto e richiede riconciliazione. `POST /campaigns/:campaignId/reconcile` è riservato all'operatore corrente e non reinvia richieste potenzialmente accettate. Se SMTP non offre evidenza successiva all'interruzione, l'esito resta incerto: nessun successo fittizio o secondo canale alla cieca.

Compleanno: anno incluso, finestra configurabile e beneficio unico per cliente/sede/anno del compleanno. Per 29 febbraio si usa 28 febbraio negli anni non bisestili. Sono richiesti data e almeno un canale attivo. Iscrizione tardiva nella finestra conserva la scadenza originaria; le correzioni non sostituiscono il beneficio già registrato. Configurazione abilita un Workflow durevole per sede, con prossima esecuzione alla mezzanotte locale anche ai cambi d'ora. Attivazione canali, lettura coupon e `customerProfileChanged` recuperano subito gli aventi diritto. I job ammessi prima del commit gestiscono la visibilità tardiva senza dipendere dal browser.

## Configurazione server

- `MARKETING_EMAIL_MODE`: `test` predefinito, `test_open` solo con `PIZZAOS_ENVIRONMENT=test`, `live` solo con ambiente production esplicito.
- `MARKETING_TEST_RECIPIENTS`: lista esatta di email consentite in modalità test, inizialmente vuota; vale anche per le push promozionali.
- `MARKETING_SMTP_URL` e `MARKETING_EMAIL_FROM`: configurazione email dedicata, distinta dall'autorizzazione agli invii operativi. SMTP ha deadline assoluta e nessun log delle credenziali.
- `MARKETING_PUSH_ENABLED=true`: abilita il canale promozionale quando anche le chiavi VAPID operative sono configurate; le iscrizioni devono appartenere a sessioni ancora attive.

WhatsApp, inattività e campagne dopo ordine sono esclusi. Le preferenze di prodotto non chiudono le decisioni di esercizio/privacy D16/D31.

Verifiche: nove test indipendenti `../customer-engagement.acceptance.test.ts`; otto casi `postgres.test.ts` verificano persistenza tra pool, coupon personali/pubblici, isolamento sede, contatto condiviso, recupero outbox, revoca dei ruoli durante salvataggio/conferma e revoca del canale prima/dopo il claim. I provider SMTP/Web Push fisici e l'esecuzione cloud richiedono un collaudo distinto.
