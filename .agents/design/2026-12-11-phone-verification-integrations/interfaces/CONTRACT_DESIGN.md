# Contratto pubblico

UI usa PlatformIntegrationsApi e PhoneVerificationApi definiti nei contratti fratelli tramite composizione HTTP same-origin. Nessuna importazione servizio dalle app. Il widget verifica restituisce solo challenge approvata relativa al candidato e baseline correnti, mai salva contatto autonomamente. L'editor dati personali aggiunge phoneVerificationId al comando esistente. Console estende navigazione piattaforma con gestione integrazioni, non la scheda integrazioni della singola sede.
