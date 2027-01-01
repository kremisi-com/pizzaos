import { describe, expect, it } from "vitest";
import { OrderingError } from "./ordering-error";

describe("errori dell'ordinazione", () => {
  const cases = [
    ["invalid_input", 400],
    ["unauthorized", 401],
    ["forbidden", 403],
    ["not_found", 404],
    ["inventory_changed", 409],
    ["service_unavailable", 503],
  ] as const;

  it.each(cases)("conserva stato e causa per %s", (code, statusCode) => {
    const cause = new Error("diagnostica interna");
    const error = new OrderingError(code, "Operazione non riuscita", { cause });
    expect(error).toBeInstanceOf(Error);
    expect(error).toMatchObject({ name: "OrderingError", code, statusCode, message: "Operazione non riuscita" });
    expect(error.cause).toBe(cause);
    expect(JSON.stringify(error)).not.toContain(cause.message);
  });
});
