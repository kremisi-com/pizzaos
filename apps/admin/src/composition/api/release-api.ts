import type { ReleaseApi, ReleaseRequest, ReleaseReport, ReleaseEntry } from "@pizzaos/domain";

async function send<T>(input?: ReleaseRequest, signal?: AbortSignal): Promise<T> {
  const response = await fetch("/api/pilot/v1/pilot/platform/releases", {
    method: input ? "POST" : "GET",
    cache: "no-store",
    credentials: "same-origin",
    signal,
    ...(input && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) })
  });
  if (!response.ok) throw Object.assign(new Error("Rilascio non disponibile"), { status: response.status });
  return response.json() as Promise<T>;
}
export const releaseApi: ReleaseApi = {
  read: (signal) => send<ReleaseReport>(undefined, signal),
  request: (input) => send<ReleaseEntry>(input)
};
