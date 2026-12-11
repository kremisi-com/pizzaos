# Contratto della bacheca

Usare `OperationalBoardApi` dal pacchetto dominio. La pagina è `/operazioni/ordini/visualizzazione-operativa?sede=…`. La pagina Regole è `/operazioni/ordini/visualizzazione-operativa/regole?sede=…`. L'adapter usa `/v1/pilot/stores/:storeId/operational-board` e suffissi `/settings` (GET, PATCH), `/orders/:orderId/work` (POST), `/depart` (POST), `/orders/:orderId/reschedule` (POST). Le azioni già disponibili nel dettaglio usano gli adapter canonici.
