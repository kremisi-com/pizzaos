export type ManagedTarget = "sandbox" | "production";
export interface ReleaseRequest {
  requestId: string;
  target: ManagedTarget;
  operation: "publish" | "restore" | "verify";
  sourceRun: string;
  expectedSha: string;
  confirmProduction: boolean;
}
export interface ReleaseVersion {
  run: string;
  version: number;
  sha: string;
  title: string;
  date: string;
  eligible: boolean;
  components: string[];
  deployments: NonNullable<ReleaseEntry["deployments"]>;
}
export interface ReleaseEntry extends ReleaseRequest {
  sourceAttempt: number;
  actor: string;
  created: string;
  status: "pending" | "review" | "resolved" | "running" | "success" | "failed" | "recovered" | "uncertain";
  runId?: string;
  probedSha?: string;
  steps?: { name: string; state: string }[];
  deployments?: Record<string, { id: string; sha: string }>;
}
export interface ReleaseHealth {
  sha: string | null;
  copy: boolean;
  access: boolean | null;
  downstream?: { release: string; copy: boolean } | null;
}
export interface ReleaseReport {
  checked: string;
  observed?: Record<ManagedTarget, NonNullable<ReleaseEntry["deployments"]>>;
  observedAt?: string;
  pilot: string;
  targets: Record<ManagedTarget, ReleaseHealth>;
  versions: ReleaseVersion[];
  entries: ReleaseEntry[];
  warnings: string[];
  incidents: { date: string; warnings: string[] }[];
  enabled: boolean;
}
export interface ReleaseApi {
  read(signal: AbortSignal): Promise<ReleaseReport>;
  request(input: ReleaseRequest): Promise<ReleaseEntry>;
}
