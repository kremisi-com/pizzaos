---
name: spec-driven-development
description: Use for PizzaOS development, bug fixes, refactoring, tests and delivery automation. Choose the risk tier, define observable acceptance, iterate on code and tests, and obtain independent review for standard and critical changes. Skip for read-only advice.
---

# PizzaOS development

## Choose the risk before editing

Read the owning module's instructions and inspect the affected callers and existing tests. State the highest applicable tier, why it applies and what would demonstrate success. Escalate when scope changes.

- **Light** — isolated presentation, copy or documentation with no behavioral or release impact. Keep acceptance in the task. Inspect the result, run proportionate checks and self-review. Request a second opinion only for specific uncertainty.
- **Standard** — bounded behavior, a bug fix or a local refactor outside the critical paths. Specify examples and failure cases in the owning flow or task. Add relevant regression tests and obtain independent review.
- **Critical** — checkout, money, identity, authorization, tenant isolation, concurrent writes, data migration, release controls or changes that can silently lose orders or data. Define public invariants and independent acceptance cases before implementation. Include failure recovery, a focused specialist review and a fresh attempt to break the candidate.

For an architectural refactor first read [architectural refactoring](references/architectural-refactoring.md). Preserve observable behavior unless the task changes it.

## Specify the outcome

Reuse current flows, decisions and public contracts. Resolve product ambiguities with Andrea. Never infer approval from a mock. For writes follow the root AGENTS.md concurrency rules even on a small change.

For complex work keep a design under `.agents/design/<date>-<feature>/design.md`. Split distinct deliverables in `TASKS.md` with `- [ ] **<folder_name>**: <outcome>`. Reuse existing designs when extending a feature. For each substantial unit capture:

- `REQUIREMENTS.md` — actors, observable examples, errors, edge cases and explicit exclusions.
- `CONTRACT_DESIGN.md` — public inputs, outputs, permissions, preconditions, invariants, postconditions and recovery. Add interface stubs only when useful to consumers.
- `INTERNAL_DESIGN.md` — implementation choices, trade-offs and verification of invariants. Revise this as experiments reveal a simpler solution.

For one cohesive change these can be sections of the same design. Avoid duplicate files for decisions already recorded at the source.

## Build and challenge

1. For critical behavior derive acceptance from requirements and public interfaces independently of the proposed solution. Use existing acceptance tests where they cover the contract. For missing high-risk cases ask a fresh agent for examples or tests with the contract, fixtures and public test helpers. Keep those expectations stable. Reproduce bugs before fixing them when feasible.
2. Iterate in small increments. Write tests before, during or after coding as appropriate. Inspect internals to add integration, boundary and regression cases. Run focused checks after each change. Simplify the implementation. Never weaken a valid assertion, skip tests or hide failures to make a run pass. If an expectation conflicts with approved behavior, show the evidence and independently review the correction.
3. Self-review the entire diff for ownership, duplicated logic, unnecessary abstractions, unrelated changes, errors, migration and recovery. Run the relevant deterministic checks in [testing strategy](../../../docs/testing/strategy.md).
4. **Standard and critical** — request an independent review from a fresh subagent with no inherited conversation. Give the candidate path and base, original scope, approved requirements, public contracts, tests and access to surrounding code. Withhold the author's rationale initially. Ask for concrete findings with severity, location, reproduction and impact. Review only. No commits, pushes, external writes or recursive delegation.
5. **Critical** — additionally request an independent specialist pass on the highest risks, e.g. atomicity and retries, permissions and isolation, release failure paths or mobile UX. Challenge the finished implementation with new counterexamples beyond the initial suite. Use generated inputs, mutation checks or fault injection where useful in an isolated environment. Check whether a plausible faulty implementation would fail. Preserve confirmed regressions as tests.
6. Verify findings against the contract. Fix confirmed defects and rerun affected checks. Ask reviewers to reassess material fixes. Record why a disputed finding is dismissed. Stop and surface unresolved blockers or an unavailable required independent review. Self-review alone cannot satisfy that gate. An agent assigned only to review or test reports back directly.
7. Exercise affected UI flows in the browser. For pilot paths and release gates run `pnpm e2e:pilot` and any additional affected suites. Update the owning docs and MCP coverage where applicable. Review final scope and follow root commit, push and Sheets instructions. Check the actual run for a published candidate and distinguish CI, deployment, online smoke and physical-device evidence.

## Keep evidence useful

In the handoff or existing review record, report tier, acceptance results, independent findings and resolutions, checks run, skips and remaining risks. For the next 10–20 comparable changes collect elapsed time, token use if available, confirmed and rejected findings, regressions after release, corrective iterations, flaky tests and verified flows. Use actual measurements only. Compare like risks before changing the workflow.

## Integration

Use the root AGENTS.md isolated worktree and PR workflow from the start. Bind review to the task head. Verify the merge group and resulting squash separately from pilot publication. Never push to main.

## Presentation and publication

A scoped CI result never lowers the risk tier. Isolated visual adjustments can be light. Changes to comparison ordering require behavioral examples and independent review. Checkout, permissions, OAuth, release policy and shared controls require full checks. Use the classifier from the trusted base and the affected browser journey. Compare elapsed PR, queue and release times for 10–20 similar tasks, tracking failures and regressions. Use the operator MCP editorial contract for approved CMS-only edits.
