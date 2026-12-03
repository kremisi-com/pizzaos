# Requisiti osservabili

1. In /ordina/checkout l’ospite conserva il carrello e vede solo l’azione di accesso; nessun pulsante di verifica disponibilità o totale.
2. Dopo accesso il totale si aggiorna automaticamente su compilazione e cambiamenti remoti, includendo consegna, benefici e, per il gruppo host, anticipi e residuo. Risposte superate non sostituiscono il riepilogo corrente. Modifiche ravvicinate sono accorpate. Il focus non si sposta ad ogni aggiornamento.
3. Un preventivo corrente è necessario per confermare. I dati carta sono già disponibili prima della conferma finale. La conferma ricontrolla sempre; se tutto coincide, checkout e pagamento procedono nello stesso clic. I contanti eseguono gli stessi controlli.
4. Se il totale cambia in aumento o diminuzione, nessun invio o pagamento: riepilogo aggiornato e messaggio «Il totale è cambiato. Controlla il riepilogo e conferma di nuovo.». Nel gruppo valgono anche anticipi e residuo. Un secondo clic ricontrolla prima di procedere.
5. Prodotti, personalizzazioni o fascia scelta cambiati richiedono correzione o riconferma, senza sostituzioni automatiche. A totale invariato il messaggio richiede di controllare le scelte, senza dichiarare una variazione del totale. Errori di rete non avviano checkout; è possibile riprovare. Resta la validazione del servizio tra quote e checkout.
6. Doppi clic producono un solo tentativo. Cambiamenti concorrenti invalidano il risultato. Stripe Elements resta montato durante refresh, conferma e 3DS. Recuperi usano richieste originali e impediscono nuovi invii.
7. Restano contatti obbligatori, zero totale, minimo carta gruppo, pagamenti personali del gruppo e aggiunte esistenti. POC e vista individuale inline all non cambiano percorso.
8. Azioni: «Conferma e paga [importo]», «Conferma e invia ordine». I vecchi inviti alla verifica manuale sono rimossi dai checkout operativi.
