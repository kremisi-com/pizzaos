# Contratto

Endpoint GET /v1/pilot/events ritirato; qualsiasi query non lo rende disponibile. L'HTTP envelope segue il404 canonico dell'applicazione. I contratti IndividualApi e OrderingService omettono il metodo events. Nessuna modifica alle firme pubbliche degli altri metodi; i client Neon continuano a consumare scopeKind/scopeId/topic/revision e rileggere le API canoniche.

Gli snapshot precedenti possono ancora contenere events/cursor. Questi sono dati legacy e non vengono più incrementati dai nuovi comandi. L'interfaccia di migrazione conserva tale informazione separatamente dalla verità economica.
