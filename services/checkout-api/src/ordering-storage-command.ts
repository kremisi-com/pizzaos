export interface OrderingStorageCommand {
  operation: "preview" | "apply" | "activate";
  expectedSourceHash?: string;
  writersStopped: boolean;
}

function invalid(): never {
  throw Object.assign(new Error("Argomenti della conversione non validi."), { code: "invalid_storage_arguments" });
}

/** Parse only explicit operational flags, before opening any database connection. */
export function parseOrderingStorageArguments(args: readonly string[]): OrderingStorageCommand {
  if (!Array.isArray(args)) invalid();
  const command: OrderingStorageCommand = { operation: "preview", writersStopped: false };
  const seen = new Set<string>();
  for (const argument of args) {
    if (typeof argument !== "string") invalid();
    const key = argument.split("=", 1)[0];
    if (seen.has(key)) invalid();
    seen.add(key);
    if (argument === "--apply" || argument === "--activate") {
      if (command.operation !== "preview") invalid();
      command.operation = argument === "--apply" ? "apply" : "activate";
    } else if (argument === "--writers-stopped") command.writersStopped = true;
    else if (argument.startsWith("--expected-source-hash=")) {
      const value = argument.slice("--expected-source-hash=".length);
      if (!/^[a-f0-9]{64}$/.test(value)) invalid();
      command.expectedSourceHash = value;
    } else invalid();
  }
  if (command.operation !== "preview" && !command.expectedSourceHash) invalid();
  if (command.operation === "activate" && !command.writersStopped || command.operation !== "activate" && command.writersStopped) invalid();
  return command;
}
