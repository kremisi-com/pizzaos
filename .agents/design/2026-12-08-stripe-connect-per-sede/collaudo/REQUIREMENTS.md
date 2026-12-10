# Requisiti

Collaudare una candidata identificata da SHA usando API, Admin e client, database test e Stripe sandbox. Riutilizzare A e B per le prove di addebito e verificare almeno un avvio di onboarding da configurazione assente, con conto sandbox dedicato se occorre.

| Scenario | Risultato osservabile |
| --- | --- |
| A e B con conti distinti | I gestori vedono solo la propria sede. Il conto inadatto mostra lo stato e non accetta carta. |
| A paga €12 con 3DS, aggiunge €2 e lascia €3,01 dopo consegna | Tre addebiti in A. Mancia €1,51 rider e €1,50 sede. Né B né PizzaOS ricevono i tre incassi. |
| B fa un ordine di gruppo con più paganti e saldo host | Quote e saldo sul conto B. La mancia dell’organizzatore è un addebito separato su B. |
| Mancia solo rider, solo sede e divisa | Tutte le ripartizioni previste sono confermate e il registro isola le sedi. |
| Carta indisponibile, pagamento contanti e totale zero | Contanti ammessi dove configurati, totale zero senza movimento Stripe. Una consegna pagata in contanti può ricevere la mancia sul conto idoneo. |
| Link scaduto, ritorno in attesa, risposte perse e doppio invio | La procedura riparte dallo stesso conto o pagamento. Un solo incasso per operazione e stato recuperabile. |
| Rimborso, scadenza, sospensione e storico | Rimborsi sul conto originario, inclusi lo storico di piattaforma e le quote gruppo. La sospensione impedisce nuovi incassi. |
| Eventi replicati, fuori ordine o del conto errato | Stato canonico coerente, nessun accesso o movimento attribuito alla sede errata. |

Accettazione sandbox quando i nuovi addebiti previsti sono riscontrati con ID e importi sui conti degli esercenti e si verifica l’assenza di addebiti PizzaOS per quei tentativi. I rimborsi di prova sul conto piattaforma riguardano fixture storiche, con evidenza separata.
