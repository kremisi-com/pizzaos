import { documentationOnly } from "./change-scope.mjs";

// A successful documentation check has no release artifact. Only step past
// explicitly identified skips. A missing or malformed real ledger stays fatal.
export async function publishedRun(read, onlyDocs = documentationOnly) {
  const seen = new Set();
  const revisions = [];
  for (let page = 1; ; page++) {
    const result = await read("actions/workflows/pilot-release.yml/runs?branch=main&status=success&per_page=30&page=" + page);
    for (const run of result.workflow_runs) {
      if (!Number.isSafeInteger(run.id) || !Number.isSafeInteger(run.run_attempt) || seen.has(run.id) ||
        !/^[0-9a-f]{40}$/.test(run.head_sha) || run.path !== ".github/workflows/pilot-release.yml" ||
        run.head_branch !== "main" || run.repository.full_name !== "kremisi-com/pizzaos" ||
        run.head_repository.full_name !== run.repository.full_name || run.conclusion !== "success" ||
        !["push", "workflow_dispatch"].includes(run.event)) throw new Error("Origine del rilascio non verificata.");
      seen.add(run.id);
      if (revisions.length && !onlyDocs(run.head_sha, revisions.at(-1)))
        throw new Error("Salto documentale non verificato.");
      revisions.push(run.head_sha);
      const { total_count, jobs } = await read("actions/runs/" + run.id + "/attempts/" + run.run_attempt + "/jobs?per_page=100");
      const matches = (name, value) => jobs.filter(job => job.name === name).length === 1 &&
        jobs.some(job => job.name === name && job.head_sha === run.head_sha && job.conclusion === value);
      if (jobs.length !== total_count) throw new Error("Registro dei job incompleto.");
      if (matches("release", "success")) return { run, checked: revisions[0] };
      if (run.event !== "push" || !matches("documentation", "success") || !matches("release", "skipped"))
        throw new Error("Pubblicazione non verificata.");
    }
    if (result.workflow_runs.length < 30) throw new Error("Nessuna pubblicazione verificata.");
  }
}
