export interface OrderingStorageCommand {
  operation: "preview" | "apply" | "activate" | "pause" | "resume" | "rollback";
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
  const operations = new Map<string, OrderingStorageCommand["operation"]>([
    ["--apply", "apply"], ["--activate", "activate"], ["--pause", "pause"], ["--resume", "resume"], ["--rollback", "rollback"]
  ]);
  for (const argument of args) {
    if (typeof argument !== "string") invalid();
    const key = argument.split("=", 1)[0];
    if (seen.has(key)) invalid();
    seen.add(key);
    const operation = operations.get(argument);
    if (operation) {
      if (command.operation !== "preview") invalid();
      command.operation = operation;
    } else if (argument === "--writers-stopped") command.writersStopped = true;
    else if (argument.startsWith("--expected-source-hash=")) {
      const value = argument.slice("--expected-source-hash=".length);
      if (!/^[a-f0-9]{64}$/.test(value)) invalid();
      command.expectedSourceHash = value;
    } else invalid();
  }
  if (command.operation !== "preview" && command.operation !== "pause" && !command.expectedSourceHash) invalid();
  if (command.operation === "pause" && command.expectedSourceHash) invalid();
  const stoppedRequired = command.operation === "activate" || command.operation === "rollback";
  if (stoppedRequired !== command.writersStopped) invalid();
  return command;
}
