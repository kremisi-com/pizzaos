# Contratto demo

Tool MCP v1. Gli identificativi di sede e bozza sono espliciti. Le scritture confermano soltanto operazioni concluse. Errori strutturati con code e message seguono i codici del pannello.

- capabilities e store_search, store_read, store_address_search, store_create, store_profile_save, store_operator_grant.
- menu_read, menu_import_preview, menu_import_apply, menu_import_status. Input import: storeId, requestId, configurationRevision, revision, ingredients, draft. Apply richiede anche fingerprint. Anteprima senza scritture. Status con storeId e requestId restituisce la ricevuta o null. Stessa richiesta e payload canonico recuperano la ricevuta. Riutilizzare la chiave per un payload diverso fallisce.
- image_upload, image_generation_start, image_generation_read, image_generation_latest, menu_photo_apply. L'avvio usa il contratto persistente per singolo prodotto. L'applicazione richiede revisione della bozza.
- promotion_list, promotion_create, promotion_save, promotion_publish, menu_publication_preview, menu_publish, storefront_verify. La pubblicazione richiede revisione e conferma esplicita. La verifica richiede sede, menu pubblicato e ID dei banner attesi.
