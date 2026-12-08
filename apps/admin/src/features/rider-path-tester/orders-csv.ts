import { validCoordinates } from "../rider-path";
import { minutesPerDay, readTime, type ImportedOrder } from "./simulation";

const requiredColumns = ["id", "latitudine", "longitudine", "inizio_fascia", "fine_fascia"];

function readRow(line: string, separator: "," | ";", rowNumber: number): string[] {
  const cell = new RegExp(`[ \t]*(?:"((?:[^"]|"")*)"[ \t]*|([^"${separator}]*))`, "y");
  const values: string[] = [];
  let offset = 0;
  for (;;) {
    cell.lastIndex = offset;
    const match = cell.exec(line);
    if (!match || (cell.lastIndex < line.length && line[cell.lastIndex] !== separator)) {
      throw new Error(`Riga ${rowNumber}. Formato CSV non valido.`);
    }
    values.push((match[1]?.replaceAll('""', '"') ?? match[2] ?? "").trim());
    if (cell.lastIndex === line.length) return values;
    offset = cell.lastIndex + 1;
  }
}

function coordinate(value: string): number {
  return /^[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:e[+-]?\d+)?$/i.test(value)
    ? Number(value.replace(",", "."))
    : Number.NaN;
}

export function parseOrdersCsv(csv: string): ImportedOrder[] {
  const rows = csv.replace(/^\uFEFF/, "").split(/\r\n|[\r\n]/)
    .map((line, index) => ({ line, number: index + 1 }))
    .filter(({ line }) => line.trim());
  const [header, ...data] = rows;
  if (!header || !data.length) throw new Error("Il CSV non contiene ordini.");
  const separator = header.line.replace(/"(?:[^"]|"")*"/g, "").includes(";") ? ";" : ",";
  const columns = readRow(header.line, separator, header.number).map(name => name.toLowerCase());
  const missing = requiredColumns.filter(name => !columns.includes(name));
  if (missing.length) throw new Error(`Colonne mancanti nel CSV: ${missing.join(", ")}.`);
  if (new Set(columns).size !== columns.length) throw new Error("Il CSV contiene intestazioni duplicate.");

  const ids = new Set<string>();
  return data.map(({ line, number }) => {
    const values = readRow(line, separator, number);
    const invalid = (message: string): never => { throw new Error(`Riga ${number}. ${message}`); };
    if (values.length !== columns.length) invalid("Numero di colonne diverso dall'intestazione.");
    const value = (name: string) => values[columns.indexOf(name)] ?? "";
    const id = value("id");
    if (!id) invalid("Identificativo ordine mancante.");
    if (ids.has(id)) invalid(`Identificativo ordine duplicato: ${id}.`);
    ids.add(id);

    const point = { latitude: coordinate(value("latitudine")), longitude: coordinate(value("longitudine")) };
    if (!validCoordinates(point)) invalid("Coordinate non valide.");
    const starts = readTime(value("inizio_fascia"));
    const end = value("fine_fascia");
    const ends = end === "24:00" ? minutesPerDay : readTime(end);
    if (starts === null || ends === null || starts >= ends) return invalid("Fascia oraria non valida.");

    const received = value("ricevuto_alle");
    const receivedAt = received ? readTime(received) : undefined;
    if (receivedAt === null) return invalid("Orario di ricezione non valido.");
    return { id, point, starts, ends, ...(receivedAt === undefined ? {} : { receivedAt }) };
  });
}
