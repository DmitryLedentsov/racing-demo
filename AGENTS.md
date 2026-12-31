# Project Instructions for Codex

## Token Efficiency & File Access
- Keep responses and reasoning concise; avoid unnecessary boilerplate or repetitive summaries.
- Before reading files, use targeted searches (`rg` / `grep`) or list directory structures rather than scanning entire folders.
- Read only relevant line ranges of files instead of dumping full files unless the file is small (< 200 lines) or full context is required.
- **Strictly ignore** dependency, build, and output directories by default: `node_modules/`, `.git/`, `dist/`, `build/`, `.next/`, `coverage/`, `playwright-report/`, `test-results/`, and lockfiles (`package-lock.json`, `yarn.lock`, `pnpm-lock.yaml`).
- **Ask for explicit permission** before reading any of the ignored directories above or any large file (> 500 lines or > 50 KB).

## Git & Version Control
- **Never** run `git commit`, `git push`, `git reset --hard`, or any history-rewriting commands without explicit user permission.
- You may run read-only git commands (`git status`, `git diff`, `git log`) to inspect changes.

## Testing & Commands
- **Playwright tests only:** You are permitted to run Playwright test commands (e.g., `npx playwright test`) autonomously to verify changes.
- **Do not** run full build pipelines, linters, dev servers, or other test suites unless explicitly requested by the user.
- Prefer running targeted Playwright spec files (e.g., `npx playwright test tests/example.spec.ts`) rather than the entire test suite to save time and tokens.
