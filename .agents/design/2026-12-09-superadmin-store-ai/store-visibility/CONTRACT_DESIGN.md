# Contratto

`PATCH /v1/pilot/restaurant-onboarding/stores/:id/site-visibility` riceve `{ expectedRevision: string, hidden: boolean }` e restituisce `{ revision: string, hidden: boolean }`. Il riepilogo piattaforma espone `siteVisibility` per ogni sede esistente. Campo omesso, tipo errato e null producono un errore di input. Una revisione superata produce 409. Solo il superadmin può scrivere.

Esempio. Con revisione `0` e sito visibile, due richieste concorrenti con `expectedRevision: "0", hidden: true` producono una conferma e un conflitto. Un operatore riceve 403. Un salvataggio del Profilo conserva lo stato impostato dalla piattaforma.
