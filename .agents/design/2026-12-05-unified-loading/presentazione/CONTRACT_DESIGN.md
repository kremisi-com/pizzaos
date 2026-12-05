# Contratto pubblico

PizzaLoading({label:string, compact?:boolean}): ReactElement; firme esistenti conservate. label accessibile ma non visibile; compact non oscura una pagina utilizzabile. Presentazione di pagina posseduta dal layout, indipendente dalle fasi dei singoli chiamanti. Nessuna API del servizio modificata.

IndividualOrderingScreen mantiene API e props pubbliche esistenti: risposte metadata/catalogo sospendibili separatamente. Prima del catalogo della sede selezionata la pagina non è utilizzabile; successo vuoto e errore sono esiti espliciti. Refresh con catalogo valido non rimonta Stripe/draft.

OperationalOrdersScreen e PersistentGroupScreen mantengono port e props esistenti. Header attende risorse iniziali necessarie; errori/riprova visibili. Il coordinatore cache/autorizzativo conserva il contratto precedente.

Testare attraverso port e DOM pubblici con fixture esistenti, senza importare implementazioni del servizio o dettagli del coordinatore. Browser: controllare geometria vera, nodo della pizza persistente fra fasi, assenza di contenuto/flash e footer/navbar. Nessun nuovo testo UX.
