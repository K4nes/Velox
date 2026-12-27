# Dependency Maintenance

Runbook for agents and maintainers upgrading Velox dependencies. Keep dependency bumps
out of feature or bugfix pull requests unless the change directly requires the new version.

## Quick start

Run:

```bash
npm run check:deps
```

It runs `npm outdated --json` and groups every outdated package into four buckets with the
verification gate each bucket requires.

## Upgrade buckets

| Bucket | Packages | Policy | Required verification |
| --- | --- | --- | --- |
| **Safe minor/patch** | Non-major updates outside Tauri and E2E (`viem`, `vite`, `oxlint`, `tailwindcss`, `radix-ui`, `lucide-react`, `shadcn`, etc.) | Batch in one `chore(deps)` PR. | `npm run verify` (+ `npm run check:seaport` if `viem` moved) |
| **E2E harness (`0.x`)** | `e2e`, `@e2e-dev/*` | Upgrade together in a `chore(deps)` PR; `0.x` minors can change runner or locator behavior. | `npm run verify` |
| **Tauri-coupled** | `@tauri-apps/api`, `@tauri-apps/cli`, `@tauri-apps/plugin-*` | Keep JS packages and Rust crates in `src-tauri/Cargo.toml` in lockstep. Do not bump while another PR edits `Cargo.toml`. | `npm run verify` + `cargo test --manifest-path src-tauri/Cargo.toml` |
| **Major / held** | Major bumps (`typescript`, `motion`, `html-to-image`, `@fontsource-variable/*`) and `@types/node` beyond the active Node LTS | One PR per major upgrade. Check migration notes and targeted surfaces (e.g., PnL card export for `html-to-image`). | `npm run verify` + surface-specific check |

## Procedure

1. Run `npm run check:deps` and pick one bucket (or safe minor/patch + E2E together when small).
2. Update the version ranges in `package.json` and run `npm install` so `package-lock.json` stays aligned (`scripts/check-lockfile.mjs` enforces this).
3. Run `npm run check:seaport` if `viem` changed.
4. Run `npm run verify`.
5. Commit with `chore(deps): <summary>` following `COMMIT.md`.
