import { createSign } from "node:crypto";
import type { ReleaseRequest } from "@pizzaos/domain";
import { z } from "zod";

const root = "/repos/kremisi-com/pizzaos";
const runs = root + "/actions/workflows/release-control.yml";
function encode(data: unknown) {
  return Buffer.from(JSON.stringify(data)).toString("base64url");
}
async function request(path: string, token: string, body?: unknown) {
  const response = await fetch("https://api.github.com" + path, {
    redirect: "error",
    signal: AbortSignal.timeout(8000),
    method: body ? "POST" : "GET",
    body: body ? JSON.stringify(body) : undefined,
    headers: {
      "User-Agent": "PizzaOS",
      Authorization: "Bearer " + token,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json"
    }
  });
  if (!response.ok) throw new Error("GitHub non disponibile");
  return response;
}
export function github(env: Record<string, string | undefined>) {
  const app = env.PIZZAOS_RELEASE_APP_ID,
    install = env.PIZZAOS_RELEASE_INSTALLATION_ID,
    pem = env.PIZZAOS_RELEASE_APP_KEY;
  if (!app || !install || !pem || !/^\d+$/.test(app) || !/^\d+$/.test(install)) return;
  const privateKey = Buffer.from(pem, "base64");
  let cache: { token: string; until: number } | undefined;
  async function token() {
    if (cache && cache.until > Date.now()) return cache.token;
    const now = Math.floor(Date.now() / 1000);
    const data = encode({ alg: "RS256", typ: "JWT" }) + "." + encode({ iat: now - 60, exp: now + 480, iss: app });
    const jwt = data + "." + createSign("RSA-SHA256").update(data).sign(privateKey, "base64url");
    const result = await request("/app/installations/" + install + "/access_tokens", jwt, {
      repositories: ["pizzaos"],
      permissions: { actions: "write", contents: "read" }
    });
    const value = z.object({ token: z.string().min(10), expires_at: z.string() }).parse(await result.json());
    cache = { token: value.token, until: Date.parse(value.expires_at) - 120000 };
    return value.token;
  }
  return {
    async dispatch(input: ReleaseRequest) {
      const response = await request(runs + "/dispatches", await token(), {
        ref: "main",
        inputs: {
          target: input.target,
          operation: input.operation,
          source_run: input.sourceRun,
          request_id: input.requestId,
          expected_sha: input.expectedSha
        }
      });
      if (response.status === 204) return;
      const body = z.object({ workflow_run_id: z.number().optional() }).parse(await response.json());
      return body.workflow_run_id?.toString();
    },
    async status(requestId: string, id?: string) {
      const auth = await token();
      const runSchema = z.object({
        id: z.number(),
        display_title: z.string(),
        head_branch: z.string(),
        status: z.string(),
        conclusion: z.string().nullable(),
        run_attempt: z.number()
      });
      const match = (row: z.infer<typeof runSchema>) =>
        row.head_branch === "main" && row.display_title === "release-" + requestId && row.run_attempt === 1;
      const run = id
        ? runSchema.parse(await (await request(root + "/actions/runs/" + id + "/attempts/1", auth)).json())
        : z
            .object({ workflow_runs: z.array(runSchema) })
            .parse(await (await request(runs + "/runs?branch=main&event=workflow_dispatch&per_page=50", auth)).json())
            .workflow_runs.find(match);
      if (!run || !match(run)) return;
      const jobs = z
        .object({
          jobs: z.array(
            z.object({
              steps: z
                .array(z.object({ name: z.string(), status: z.string(), conclusion: z.string().nullable() }))
                .optional()
            })
          )
        })
        .parse(await (await request(root + "/actions/runs/" + run.id + "/attempts/1/jobs", auth)).json());
      return {
        id: String(run.id),
        done: run.status === "completed",
        steps: jobs.jobs
          .flatMap((j) => j.steps ?? [])
          .filter((s) => /^(Autorizza|Prepara|Pubblica|Registra|Verifica|Controlla)/.test(s.name))
          .map((s) => ({ name: s.name, state: s.conclusion ?? s.status }))
      };
    }
  };
}
