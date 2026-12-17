# Magazzino · Allergeni AI

## Requisiti e accettazione critica
Un operatore seleziona ingredienti della propria sede. Solo il nome alimenta proposte per Contiene e Può contenere. Se Latte diventa Uova, mostrare la rimozione e l'aggiunta. Verifica individuale revocata alla modifica. Annullare, ricevere un errore o una risposta incerta non deve cambiare dichiarazioni. Nessun aggiornamento per righe invariate o non verificate.

## Contratto
POST /v1/pilot/stores/:id/inventory/allergen-suggestions riceve ingredientIds distinti (1–20) ed emette ingredientId, name, food (null per incertezza). Lettura operatore sul catalogo autorevole prima della chiamata esterna, con misurazione del consumo. Nessuna scrittura di ingredienti.
PUT inventory applica un solo batch food con expected e value completi e expectedName obbligatorio per il client AI. Omissione di expectedName mantiene il contratto manuale, null invalido. Controllo atomico operatore, sede, ID, nome e food. Nome cambiato, eliminazione o modifica food respingono tutto. Preservare scorte e campi indipendenti.

## Implementazione e prove
Dialog separato dall'autosalvataggio, apertura solo a editor pulito. Mantenere snapshot iniziale, ignorare risposte tardive dopo chiusura o cambio sede. Su esito incerto rileggere prima di ulteriori scritture, confrontare con nome e valori originali o desiderati, preservare la revisione in conflitto. Verificare anche ID estranei, output incompleto, lotti multipli e doppio invio.
