# Punto zero dati test

Intervento amministrativo approvato da Andrea: azzerare solo il test online, conservando La Pizza Speciale (verifica-online), configurazione completa, catalogo pubblicato/bozze, immagini e accessi staff/superadmin. Eliminare Napo Pizza e tutti i dati cliente/operativi anche degli account staff. Nessun nuovo backup e nessuna operazione presso provider esterni. Produzione, locale, demo, altri branch e backup preesistenti esclusi.

Una procedura del servizio checkout produce anteprima e impronta; l'applicazione richiede la stessa impronta. Transazione esclusiva sulle tabelle applicative, controllo entities, nessun job pending/running, ricostruzione delle proiezioni e confronto completo del materiale conservato prima del commit. Nessuna API pubblica o interfaccia admin aggiunta. Le modifiche concorrenti del checkout restano escluse dal commit.
