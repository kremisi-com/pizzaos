type PilotAnalyticsErrorCode = "unauthorized" | "forbidden" | "not_found" | "invalid_input" | "revision_conflict" | "service_unavailable";

export class PilotAnalyticsError extends Error {
  readonly statusCode: number;

  constructor(readonly code: PilotAnalyticsErrorCode, message: string) {
    super(message);
    this.name = "PilotAnalyticsError";
    this.statusCode = { unauthorized: 401, forbidden: 403, not_found: 404, invalid_input: 400, revision_conflict: 409, service_unavailable: 503 }[code];
  }
}
