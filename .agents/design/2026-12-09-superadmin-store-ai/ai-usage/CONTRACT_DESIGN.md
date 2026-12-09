# Contratto

`GET /v1/pilot/restaurant-onboarding/platform/ai-usage` è riservato al superadmin. Risponde con `{ month: string, trackingSince: string, inputTokens: number, outputTokens: number, totalTokens: number, unmeasuredRequests: number }`. Mese come YYYY-MM, data di avvio in ISO 8601. Una lettura indisponibile produce un errore HTTP.
