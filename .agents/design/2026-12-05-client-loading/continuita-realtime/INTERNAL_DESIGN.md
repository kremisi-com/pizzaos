# Disegno interno: continuità e realtime

Estendere il registro dell'incremento precedente con snapshot, dirty generation, request generation e subscription consumer. Applicare risposte solo a scope/epoca/chiave ancora validi. Se invalidato in volo, coalescere una rilettura successiva; cancellare è facoltativo e non è la garanzia di correttezza. Non applicare confronti lessicografici alle revisioni.

Mappare topic/scope del dominio alle risorse; verificare prima gli emettitori effettivi. Conservare la semantica dei segnali vuoti e delle boundary temporali del controller corrente: non sono un no-op. Condividere il refresh tra consumer senza spostare nel package realtime regole del carrello. Valutare centralizzazione delle sottoscrizioni solo dove riduce duplicazioni dimostrate, mantenendo ACL e scope correnti.

Includere il ramo gruppo: distinguere iniziale ricevuto da shell, bisogno di riconciliazione e catalogo. Avviare il catalogo dalla sede già conosciuta senza attendere una rilettura del gruppo, ma non applicare snapshot di una generazione precedente. Gli aggiornamenti durante scritture non cancellano note o cambiano expected revision del comando pendente. Collegare risultati/mutazioni alle invalidazioni pertinenti, senza inserirli nella cache delle letture generiche.

Su focus/reconnect rivalidare sessione/contesto e risorse attive; non un timer di polling. Ogni gap rende esplicita la freschezza. Scartare snapshot protetti su logout/revoca, mantenere il draft browser secondo le regole correnti. Memory lifecycle limitato ai consumer e alle risorse necessarie; misurare crescita tra sedi/route e smaltire scope obsoleti.

Checklist: R1 continuità route; R2 matrice invalidazioni; R3 dirty generation; R4 epoche e guardie; R5 focus/reconnect/storage e boundary; R6 integrazione transazioni/Stripe e preservazione draft; R7 nessuna nuova persistenza o trasporto operativo.
