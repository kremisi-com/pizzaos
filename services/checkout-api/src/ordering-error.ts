import type { IndividualAvailability, IndividualErrorCode } from "@pizzaos/domain";

export class OrderingError extends Error {
  readonly statusCode: number;
  availability?: IndividualAvailability;
  constructor(readonly code: IndividualErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "OrderingError";
    this.statusCode = code === "unauthorized" ? 401 : code === "forbidden" ? 403 : code === "not_found" ? 404
      : code === "invalid_input" ? 400 : code === "service_unavailable" ? 503 : 409;
  }
}
