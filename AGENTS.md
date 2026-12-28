# PizzaOS Agent Guidelines

## Mission

Build and evolve PizzaOS as a maintainable monorepo composed of three independently owned product surfaces:

- `landing`: product storytelling and marketing
- `client`: customer ordering
- `admin`: restaurant operations and insights

The three surfaces belong to one ecosystem while retaining distinct responsibilities, navigation, and visual expression.

## Development stage

PizzaOS is in active development and has no active customers or restaurant operators. The deployed pilot and demos are test environments.

Within the requested scope, evolve APIs, schemas, and workflows directly when it simplifies the product. Add compatibility layers, deprecation periods, or staged rollouts only when an actual dependency or explicit requirement calls for them. Update affected callers, tests, and documentation in the same change.

## Context loading

Use progressive disclosure.

1. Identify the module that owns the requested change.
2. Read its nearest `README.md`.
3. Read its local `AGENTS.md` when present.
4. Load child documentation only when directly relevant.
5. Move upward only when broader architectural context is required.

Do not automatically read unrelated sibling modules, historical documents, or the complete documentation tree.

README files describe the current architecture. Historical documents should only be consulted when the reason behind an existing decision matters.

## Ownership

Repository structure represents conceptual ownership.

- `apps/` owns routing, page composition, and app-specific UX.
- `packages/` owns reusable capabilities and public contracts.
- `services/` owns server-side capabilities, persistence, and external integrations.

Modules communicate through public contracts.

Apps must not import from other apps. Packages must not depend on applications or service implementations. Sibling modules must not depend on each other's private implementation. Business logic must always have a clear owner.

Read the relevant directory README before making cross-module changes:

- [`apps/README.md`](apps/README.md)
- [`packages/README.md`](packages/README.md)
- [`services/README.md`](services/README.md)

## Global product constraints

Product-facing UI and content must use Italian.

PizzaOS uses one shared brand system with controlled surface-specific expressions. Do not flatten the applications into one generic visual language or turn them into unrelated design systems.

Do not introduce direct app-to-app runtime coupling. Backend behavior, persistence, payments, and integrations must belong to an explicit service or module owner.

Do not reference the restaurant brand from the UX foundation source document in product code, copy, documentation, or mocks.

## Engineering principles

Implement the smallest complete increment that keeps affected callers consistent and respects the repository's ownership boundaries.

Keep TypeScript, tests, and linting clean. Do not suppress errors using `any`, `@ts-ignore`, disabled lint rules, or equivalent shortcuts.

Prefer public package entry points and avoid deep imports into package or service internals.

## Workflow

1. Before editing, fetch origin/main and create a dedicated codex/* branch and linked worktree from it for this task using the [local workspace layout](#local-pizzaos-workspace). Attach the checkout to the chat. Reuse it for subsequent iterations. Never develop on main or share a working tree between concurrent tasks. Identify the owning module.
2. Read its nearest README and local instructions.
3. For every development change, automatically apply [spec-driven-development](.agents/skills/spec-driven-development/SKILL.md), including fixes, tests and workflows. Use other relevant skills alongside it. Read-only questions do not start development.
4. Classify the highest risk (light, standard, critical) and define observable acceptance before coding. Reassess if scope expands. Keep critical acceptance independent of implementation.
5. Iterate on the smallest complete change and tests together. Self-review the diff and run relevant deterministic checks.
6. For standard and critical work, request a fresh independent reviewer. For critical work also request a specialist review and challenge the result with new failure cases. Review-only assignments report findings directly without delegating, editing or publishing.
7. Resolve confirmed defects, rerun affected checks and verify affected user journeys. Follow [testing strategy](docs/testing/strategy.md), including `pnpm e2e:pilot` for the ordering, fulfillment and release paths.
8. Align documentation, review the final diff and repository status, then commit and push as described below. Keep evidence of the checks and review outcomes. Distinguish the verified push from the CI and deployment results.

### Local PizzaOS workspace

For the checkout at `D:\Projects\github\pizzaos` and its linked worktrees, use `D:\Projects\.work\pizzaos` as the shared workspace root. On other machines use the equivalent project-local layout outside the repository. Keep the primary checkout in place. Never create loose task folders directly in `D:\Projects` or `D:\Projects\github`.

- Create each linked checkout with `git worktree add` in `worktrees/<task>`. Use a unique task directory name and reuse it only for that same task.
- Put scratch files in `temp/<task>`, private build caches in `cache/<task>`, test results and evidence in `tests/<task>` and backups in `backups/<task>`. Use process-local overrides for configurable paths. Leave required in-checkout outputs and shared package stores in place.
- Start with fresh directories. Track which artifacts this task created as disposable. Treat existing, imported, shared and unrecognized content as retained.

At successful handoff, automatically clean up this task's disposable files without waiting for a separate request. Stop only processes started for this task. From outside its directories, verify ownership, inactivity and resolved paths under its own `temp`, `cache` and `tests` directories. Remove only known disposable outputs by literal path, then their empty task directories. Never follow junctions or symlinks, sweep by age or name, or delete a category root. Keep backups, credentials, evidence, user files and unfinished work. On interruption, uncertainty or error, leave affected files in place and report what remains. Handle worktrees separately under the integration rules below.

### Commit and push during development

Commit only the task changes, push to the matching remote task branch and verify its SHA. Open a draft PR to main. After SDD reviews and checks, inspect the current diff and head again. Mark the PR ready. Wait for successful required checks on the reviewed head, then immediately enqueue only this authorized task with GitHub enqueuePullRequest (expectedHeadOid set to that SHA). Verify the enqueued head and monitor it through automatic integration. Never arm deferred auto-merge on an unchecked branch. The queue squashes. Never bypass checks or use admin merge. If the head changes, re-review it. Resolve conflicts in the task worktree and repeat verification. Do not automatically merge unrelated, external or bot PRs.

Monitor PR, merge group, actual squash on origin/main, pilot release and online checks separately. If superseded, verify inclusion in the newer successful release. Apply the Sheets rule below to the integrated SHA. After handoff, from outside the checkout remove only this task's clean, unused worktree with git worktree remove, without force, after verifying the merged head and checking for local files worth retaining. Preserve dirty or active checkouts.

### Google Sheets requirements review

After verifying a push to main, reconcile [confronto-requisiti-pizzaos](https://docs.google.com/spreadsheets/d/1jYOtw6ywF3Xp4fmT-CiRmYqEzl6IXJgb4cAMwsJbtoU/edit) with the changes now on origin/main. For other branches, defer until integration. Skip changes with no impact on the comparison, landing, sources or pilot roadmap. Never commit a sync marker to Git.

Use the Google Sheets connector. Read the current tabs and the revision in Riepilogo. Compare the intervening commits with the owning flows, tests and deployment records. Match by ID and scope, never by row position alone. Update only supported evidence and task progress. Keep local tests, provider checks and online acceptance distinct. Preserve historical baselines, manual notes, formulas, priorities, decisions and conditions. Ask Andrea before adding labels or changing scope.

Reread targets before writing. If the revision is missing or ambiguous, a concurrent edit conflicts, or access fails, report the gap without overwriting it. Verify changed cells and summary counts before advancing the reviewed revision in Riepilogo. Leave unresolved changes pending for the daily check. Do not rewrite unchanged cells.

### Mutations and concurrency

For each new or changed write flow, define its owning module, atomic write unit, preconditions, permission checks, and cross-resource invariants in the requirements and public contract before implementation. A browser reread is not a concurrency guarantee: validate preconditions and apply related changes atomically in the authoritative service.

Send intentional changes through the owning public contract. Define omission/null semantics and preserve independently updated fields. Object-key order must not create false changes; preserve meaningful array ordering. On a queued rebase, a field changed both locally and remotely must not silently acquire a new expected value.

Specify what happens with an uncertain response after a possible commit, late reads, remote invalidations during a write, and editor/store changes. Preserve drafts; reconcile uncertain outcomes in a read before retrying and never silently replace conflicting preconditions. Success feedback requires a confirmed result and a consistent editor state.

Admin forms should reuse the public app-local autosave lifecycle when applicable, supplying domain-specific adapters rather than embedding business rules in the lifecycle module. Add meaningful concurrency tests for the affected behavior: independent and same-field writes, queued edits, lost response after commit, late reads, and resource switch/unmount. Update the owning flow and distinguish local checks from online evidence.

### Documentation alignment

For changes to user or operational behavior, follow the [documentation maintenance workflow](.agents/product-definition/README.md#manutenzione-nella-stessa-modifica). Update the owning flow and its edge cases with the implementation and relevant tests; update the flow inventory or roadmap only when coverage, status, or remaining gaps change. Keep approved behavior, implementation, local verification, and online evidence distinct. Dated SDD reviews remain evidence for their recorded version, not current product indexes.

For every added or changed product capability, record the [MCP coverage decision](.agents/product-definition/mcp-coverage/README.md) for the affected implementation. Keep the tool registry, public contract and MCP tests aligned when exposure changes.

## Definition of done

A change is complete when:

- the implementation works;
- relevant tests and checks pass, required reviews are complete and no blocking finding remains;
- public behavior and documentation are consistent;
- ownership boundaries remain respected;
- only expected files changed.

Any intentional architectural deviation must be explicit and documented.

## Scoped delivery and editorial changes

For a supported CMS change use the Codex editorial MCP tools with the superadmin's explicit grant. Inspect the draft and publication, save only requested fields, compare all pending differences before publishing and reread after a write. Ask before publishing unrelated edits. Keep authorization for publication separate from OAuth consent. If the grant is missing, report the access gap. Do not silently hardcode managed content. CMS-only writes need no Git change.

For isolated presentation edits follow the [scope rules](docs/testing/strategy.md#verifiche-mirate). Keep observable acceptance in the task and avoid modifying shared documentation when behavior is unchanged. For changed behavior update the owning flow. Use separate ports per checkout. Check MCP coverage before pushing. Keep all required statuses, review levels and the protected merge queue. Report tested, integrated and published states separately. Confirm reused deployment IDs and individual revisions in the release evidence.
