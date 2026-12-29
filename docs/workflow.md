# Workflow — story lifecycle, report format, Do/Don't, guardrails

Core rules, product invariants, security rules, commands, and the Definition of Done live in [`AGENTS.md`](../AGENTS.md). This file covers the day-to-day workflow.

---

## Story lifecycle

1. On `next step`: re-read `AGENTS.md` and `IMPLEMENTATION.md`, pick the next story, mark it `[~]`, and restate its ID, title, and acceptance criteria.
2. Implement only that story, including tests that cover every acceptance criterion.
3. Run tests/lint via Docker Compose; everything must pass.
4. Mark it `[x]`, add Done notes, and log decisions as ADRs by creating `docs/adr/ADR-NNN-<slug>.md` (moved text unchanged) and adding one index row (number, title, topic, status, link) to `docs/adr.md`; update `docs/features.md` when feature behavior changes (add an invariant to `AGENTS.md` only if it must never break); update `docs/architecture.md` when architecture, data model, API, non-functional requirements, or assumptions change; update `README.md` / `AGENTS.md` if commands, config, or structure changed. Whenever `.env.example` changes, copy it to `.env` as well so local `docker compose up -d --build` uses the complete development configuration. When the last story of an epic is done and its milestone checkpoint is recorded, move the epic and milestone unchanged to `docs/implementation-archive.md` and leave a link in `IMPLEMENTATION.md`, so the active plan stays short. Run `python3 scripts/check-docs.py` when docs or ADRs change; it must pass, and CI runs it on every push and pull request.
5. Report using the format below, then STOP and wait.

### Report format

```
✅ Done: <ID> <title>          (or ⚠️ Partially done, listing what's missing)
Changes: <files created/modified>
Acceptance criteria: <each one, with ✔ and how it was verified>
Tests: <what ran, result>
New stories added: <IDs + titles, or "none">
Next up: <ID> <title> (<one-line summary>)
→ Say "next step" to continue.
```

---

## Commit / PR convention

- Format: `[E1-S3] <short description>` — one story per commit/PR.
- **Agents must never run `git commit`.** Stage changes with `git add` and hand off; the user commits.
- Keep commits focused on the story; do not mix unrelated changes.

---

## Do / Don't

### Do

- Read `AGENTS.md` and `IMPLEMENTATION.md` before starting any work.
- Write or update a story before writing code.
- Mark the story `[~]` before implementing and `[x]` only after verification.
- Add tests for every acceptance criterion.
- Run tests and lint via Docker Compose.
- Keep `README.md`, `AGENTS.md`, `IMPLEMENTATION.md`, `docs/features.md`, `docs/architecture.md`, and the `docs/adr/` ADR file plus `docs/adr.md` index in sync.
- Run `python3 scripts/check-docs.py` whenever docs or ADRs change; it must pass, and CI runs it on every push and pull request.
- Document new configuration in `.env.example`.
- When `.env.example` changes, copy it to `.env` for local development so `docker compose up -d --build` is fully configured; never stage or commit `.env`.
- Stage changes with `git add` and stop.

### Don't

- Don't add unneeded dependencies.
- Don't change the external port from `24751` (use `HOST_PORT` for overrides).
- Don't skip tests or mark a story done without evidence.
- Don't commit secrets or `.env`.
- Don't expose databases or internal services to the host.
- Don't hardcode UI strings; use the i18n module (`frontend/src/i18n/en.ts`).
- Don't call Open Food Facts from the server; it must be called directly from the phone only.
- Don't store Open Food Facts photos on the server; hotlink with attribution or show placeholder.
- Don't log invite tokens, recovery tokens, login/WebAuthn challenges, or passkey assertions.
- Don't start a second story in the same turn.
- Don't expand scope silently; add a story instead.
- Don't run destructive or irreversible commands during development or testing.
- Don't run `git commit`.

---

## Guardrails

- **Never run `git commit`.** Stage changes with `git add` and hand off; the user commits.
- **Never perform destructive or irreversible actions** during development or testing. Add a dry-run/test seam instead of weakening real behavior.
- **Don't expand scope silently.** New features, frameworks, or dependencies that were not requested go in the backlog as a story, not into the current change.
- **Keep status honest.** A story is `done` only with recorded evidence; never mark work done to move on.
- **One story at a time.** After reporting a completed story, stop and wait for `next step`.
