---
name: version-workflow
description: Run one project version end to end with the agreed model split. gpt-6.3-astra plans and reviews; the main Opus session orchestrates, audits, implements and verifies. Pauses for the user's approval at each gate.
argument-hint: "<what this version should do, in plain words>"
disable-model-invocation: true
---

# Version workflow

The user's goal for this version is: **$ARGUMENTS**

If that's empty, ask what the version should do before anything else.

`ARCHITECTURE.md` is the source of truth. Don't build anything that contradicts it; ask first, then update it. If the project has a `CLAUDE.md` and it disagrees with this file, follow `CLAUDE.md` and tell the user.

## Model roles and effort

- **Orchestrator, implementor, verifier:** this main session (Opus), at the session's own effort level.
- **Planner:** `ocx-gpt-6-3-astra` agent, effort `high`.
- **Plan auditor:** whoever didn't write the plan. This session audits astra's plan; `ocx-gpt-6-3-astra` at `medium` audits an inline plan.
- **Reviewer:** `ocx-gpt-6-3-astra` agent, effort `medium`.
- **Broad codebase search, only if needed:** `Explore` agent, effort `low`.

The user's instruction here is to use these agents and set these effort levels explicitly on the Agent calls. Don't spawn others. Implement in this session, because it holds the cached context. Use a `fork` only for a truly separate chunk, and say so first.

## Steps and gates

Stop at every **GATE** and wait for the user's go-ahead. Never skip one.

### 1. Scope (main session)
- Read `HANDOFF.md`, the top of `CHANGELOG.md`, `README.md`, and the `ARCHITECTURE.md` sections that match the goal.
- Pick the target version from the latest real changelog entry:
  - MAJOR: breaking schema, API or data changes, only with the user's explicit approval.
  - MINOR: new features.
  - PATCH: fixes, tuning, tooling and docs.
- List anything the goal needs that `ARCHITECTURE.md` doesn't cover or leaves open. If the file is empty or missing a needed section, propose the text for that section only.
- **GATE 1:** show the target version, the architecture sections, proposed architecture text, open questions, and whether the astra planner is worth it. For a small PATCH, offer to plan inline.

### 2. Plan
**Draft.** Give astra a tight, self-contained brief, because it starts with no context:
- the goal and target version;
- the exact `ARCHITECTURE.md` sections and file paths to read (don't ask it to explore the whole repo);
- the constraints that apply;
- the output: a plan headed `# X.Y.Z: Title`, with numbered steps naming the files, tests and verify commands for each. It **returns the plan as text and doesn't write files**.

Check the draft against `ARCHITECTURE.md` and the code. Fix real problems; don't re-plan from scratch.

**Architect audit, as necessary.** Run it when the plan touches the schema or migrations, concurrent writes, transactions, background jobs, caching or sync, an interface shared between modules, an outside service, or a new dependency or abstraction. Otherwise skip it and say why in one line.

Review like a principal systems architect. Audit the spec for:
- **Race conditions:** lost updates, check-then-act gaps, unsafe retries, wrong transaction boundaries.
- **Coupling bottlenecks:** modules that must change together, shared tables or services everything waits on, circular dependencies.
- **State-sync failures:** two sources of truth, stale caches, partial writes, no recovery after a failure midway.
- **Over-engineering:** layers, options or services the goal doesn't need. Name the simpler version.

**Only list flaws and concrete fixes.** No praise, summary or general advice. One entry per flaw, worst first: where it is, what goes wrong, the fix. If there are none, say "No flaws found."

Check each flaw, then put the real fixes into the plan.
- **GATE 2:** show the plan in chat, the audit's flaws and fixes, and any you rejected with the reason. The user agrees or edits it. **No code before this.**
- Once approved, save the plan under "In progress" in `HANDOFF.md` and apply the agreed `ARCHITECTURE.md` changes.

### 3. Implement and verify (main session)
- Implement only what the approved plan says. Ask before anything outside it.
- After each meaningful step, run the verify commands in `ARCHITECTURE.md` that apply (build, lint, tests, migrations against a test database). If none are recorded, agree them in the plan and record them there.
- Ask before running anything that changes or deletes real data.
- Put temporary output in the scratchpad, never in the project.
- Report progress in short lines. Stop and ask if a step fails twice or the plan turns out wrong.
- **GATE 3:** everything passes. Summarize the changes and test results. Ask whether to run the astra review. For a small PATCH, the default is to skip it.

### 4. Review (astra, medium, optional)
- Brief it with the changed files, the approved plan and the `ARCHITECTURE.md` sections. Ask only for correctness bugs and architecture violations, not style. It returns findings as text and doesn't edit.
- Check each finding yourself. Fix the real ones and verify again.
- **GATE 4:** show the findings with your verdicts and fixes.

### 5. Close out (main session)
- `ARCHITECTURE.md`: make sure it matches what was built.
- `HANDOFF.md`: replace the "In progress" plan with the outcome (works as intended / needs improvement or change / bugs), current state, next steps and open issues.
- `CHANGELOG.md`: newest first, `## X.Y.Z (YYYY-MM-DD): Title`.
- `README.md`: update only if setup or usage changed.
- Don't commit unless the user asks.
