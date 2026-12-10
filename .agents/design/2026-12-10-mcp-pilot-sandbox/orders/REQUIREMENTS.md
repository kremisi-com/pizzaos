# Requisiti

- Ritiro in contanti, ritiro con carta e consegna con carta usano lo stesso preventivo e checkout del cliente. Una coppia sede, operatore e identificatore della prova individua un solo checkout; un esito incerto richiede recupero con la stessa chiave.
- Il collaudo opera esclusivamente nell’ambiente autorevole di test, con identità cliente e rider di prova dedicate e distinte dai privilegi dell’operatore. L’operatore deve essere autorizzato per la sede. L’identità autorizzata del rider viene indicata esplicitamente dall’operatore. La consegna usa la scelta esplicita nella transizione di partenza e il contratto rider per il completamento.
- Nessun dato di carta o segreto provider entra in MCP. Per la carta un pagamento Stripe test confermato e riconciliato è evidenza distinta dallo stato dell’ordine. La lettura finale lato cliente ha evidenza distinta dall’accesso browser e dalle notifiche.
