# Requisiti approvati
- Ogni sede può salvare due colori #RRGGBB, primario e secondario. Nessuna personalizzazione mantiene PizzaOS (#B74424, #0A384F). Ripristino esplicito tramite null.
- Operatori autorizzati e superadmin modificano dal Profilo, accanto al logo, con picker/codice e anteprima. Cambi sede non trasferiscono bozze. Errori/conflitti preservano la bozza e usano il retry già previsto.
- Campo omesso conserva la palette salvata; null ripristina. Valori malformati, parziali, tipi non stringa e chiavi extra sono rifiutati atomicamente. Permessi e revisioni esistenti si applicano.
- Catalogo pubblico e identità storefront restituiscono la palette della sola sede. La palette deve partecipare alle invalidazioni realtime pubbliche.
- Client: primario per azioni/link/selezioni, secondario per accenti e Carrello flottante. Tutte le sfumature (hover, soft, RGB/trasparenze, bordi, ombre, focus) sono derivate senza campi separati. Testi leggibili anche con #FFFFFF, #FFFF00, #000000: contrasto del testo normale almeno 4.5:1 rispetto allo sfondo; focus almeno 3:1 su sfondo bianco. Link su bianco devono restare leggibili.
- La palette originale resta il default. Errori/successo/avviso mantengono i propri colori, logo originale e sfondo logo esplicito mantengono identità. Il tema admin non cambia.
- Menu, dettagli/portali, carrello, checkout, gruppo, storico, informazioni e accesso storefront devono usare il tema della sede. Cambio sede, route e reload non devono lasciare colori della sede precedente. Demo non eredita palette reali.
