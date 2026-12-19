# Pubblicazione della sede · rischio critico

## Requisiti e accettazione
La prova da listino di due mesi senza carta e Grow diretto assistito via API conservano i rispettivi ingressi. Il primo pagamento confermato è obbligatorio per Grow diretto. Nessun nuovo trasferimento demo, simulatore o modifica a prezzi e provider. La sede nasce sospesa. Con canone valido, indirizzo, menu visibile e dominio disponibile il super admin può pubblicare anche senza Connect. Contanti ammessi per omissione, vietati con cashAllowed falso. In questo caso serve un conto pronto con identificativo. Nessuna deroga per blacklist, carte o Satispay.

La prima pubblicazione richiede un periodo di prova o canone con termine noto e strettamente futuro anche al salvataggio. Un termine assente o già raggiunto blocca la pubblicazione anche se la tolleranza è in corso o prorogata. Dopo il rinnovo si può riprovare. Una sede già pubblicata conserva gli ordini durante la tolleranza secondo le regole esistenti.

## Contratto
Checkout API possiede POST stores/:id/publish. Sottodominio obbligatorio, nessun parametro per sovrascrivere pagamenti o canone. La prima pubblicazione registra insieme nome disponibile, data e ordini sospesi. Un tentativo concorrente con altro nome fallisce. In caso di risposta incerta rileggere il dettaglio della sede prima di riprovare. Ripetere lo stesso nome lascia intatta una successiva apertura esplicita. Il Profilo e la configurazione generica conservano il vincolo sui contanti anche se il client omette o altera il campo. Il divieto si applica anche a nuovi saldi positivi e aumenti manuali in contanti. Restano possibili gli incassi esterni già confermati. Il cliente non può usare un preventivo precedente per superare una sospensione o pagare un saldo positivo in contanti se vietato.

## Verifica e implementazione
Controllare la sede nella transazione di configurazione e il canone e Connect nell'UPDATE condizionale. Provare due connessioni PostgreSQL con canone cambiato, conflitto di nome, conto assente e carta forzata. Verificare anche la proiezione della dashboard e ordini dopo attivazione. I test locali non certificano la produzione.
