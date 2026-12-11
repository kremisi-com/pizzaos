import { OrderingError } from "../ordering-error";

/** Italian national input is accepted; other destinations require an explicit country code. */
export function normalizePhone(value: string): string {
  if (typeof value !== "string" || value.length > 100 || !/^[+\d\s().-]+$/.test(value)) throw new OrderingError("invalid_input", "Inserisci un numero di telefono valido.");
  let phone = value.replace(/[\s().-]/g, "");
  if (phone.startsWith("00")) phone = `+${phone.slice(2)}`;
  else if (!phone.startsWith("+")) phone = `+39${phone}`;
  if (!/^\+[1-9]\d{7,14}$/.test(phone)) throw new OrderingError("invalid_input", "Inserisci il numero completo di prefisso internazionale.");
  return phone;
}
