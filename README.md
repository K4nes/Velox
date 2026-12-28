<p align="center">
  <img src="public/velox-logo.png" alt="Velox" width="64" />
  <h1 align="center">Velox</h1>
  <p align="center">
    <strong>Local operator console that automates multi-wallet NFT minting, trading, transfers, swaps, and PnL tracking.</strong><br />
    Zero remote backend. Zero accounts. Zero tab-switching.
  </p>
</p>

<p align="center">
  <a href="package.json"><img src="https://img.shields.io/badge/version-0.4.6-0f172a" alt="Version 0.4.6" /></a>
  <a href="package.json"><img src="https://img.shields.io/badge/React_19_+_Tauri_2-2563eb" alt="React 19 + Tauri 2" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-16a34a" alt="License: MIT" /></a>
</p>

<p align="center">
  <a href="#features">Features</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#quick-start">Quick Start</a> ·
  <a href="#verification">Verification</a> ·
  <a href="#documentation">Documentation</a>
</p>

## Overview

Running NFT drops across dozens of EVM wallets normally means juggling marketplace tabs, browser wallet popups, spreadsheets, and one-off scripts. Velox wraps marketplace and on-chain APIs into one local desktop and web console backed by a single wallet store. Weeks later, you can open one window to check eligibility, schedule a drop across folders, sweep collection offers, and export a priced PnL card from the same records.

**Status:** Experimental — early pre-1.0 prototype; breaking changes are expected.

## Features

- **Scheduled multi-wallet minting** — arm independent drop tasks for OpenSea and Scatter, timed against chain block time with automatic ERC-20 approvals.
- **Batch eligibility snapshots** — sign wallets in with SIWE, read per-stage eligibility, price, and mint caps, and store snapshots locally.
- **Bulk and instant selling** — list held NFTs across wallets at one price or accept OpenSea collection offers through Seaport in a single batch run.
- **Multi-wallet transfers and swaps** — consolidate ERC-721 and ERC-1155 tokens to one address and route token swaps or WETH wraps through Relay.
- **Portfolio and PnL analytics** — scan wallet holdings with OpenRarity ranks, track daily and lifetime PnL records, and render shareable PNG cards priced with 60-second cached ETH/USDT quotes.
- **5 EVM chains out of the box** — operate on Ethereum, Base, Robinhood Chain, ApeChain, and Ink with rotating OpenSea keys and per-chain Alchemy or Ankr RPCs.
- **Desktop installers with signed updates** — ships as a per-user Windows NSIS installer and a portable Linux AppImage with minisign-verified in-place updates.

## Architecture

```mermaid
flowchart LR
  UI["Velox UI (React 19)"] -->|sign & read| IDB["IndexedDB + viem (local)"]
  UI -->|direct HTTPS| APIs["OpenSea / Scatter / Relay / RPC"]
  UI -->|3 cookie/key calls| Bridge["Tauri commands or Vite /api"]
  Bridge -->|SIWE + quote| Upstream["OpenSea Auth / CoinMarketCap"]
```

Every wallet private key stays in the local IndexedDB database and signs transactions in-process with `viem`. Only three calls (`auth_nonce`, `auth_token`, and `eth_usdt_price`) cross the local bridge because they need an upstream cookie or a server-side header the webview cannot attach directly.

| Data | Leaves machine? | Notes |
| --- | --- | --- |
| Wallet private keys | **Never** | Stored unencrypted in local IndexedDB; leaves only if you explicitly export a JSON backup in Settings. |
| Signed transactions & SIWE signatures | Yes | Sent directly to your configured RPC, OpenSea, Scatter, or Relay endpoints. |
| OpenSea & RPC API keys | Yes | Sent from the app to their respective providers; never sent to a Velox server. |
| CoinMarketCap API key | Yes | Forwarded through the local Tauri command or dev `/api/price/eth-usdt` route to CoinMarketCap. |

> **Security note:** Private keys and provider keys are stored unencrypted in IndexedDB (and in exported JSON backups). Use a dedicated browser profile and operational wallets you are willing to expose.

## Tech Stack

| Layer | Technology |
| --- | --- |
| Frontend | React `19.2.8`, TypeScript `~6.0.2`, Vite `8.3.0`, React Router `7.18.4` |
| Styling & UI | Tailwind CSS `4.3.3`, Radix UI `1.8.1`, shadcn `4.22.1`, Animate UI `2.0.0`, Motion `14.3.1` |
| Web3 & Charts | `viem` `2.57.13`, `d3-scale` `4.0.2`, `d3-shape` `3.2.0`, `html-to-image` `1.11.13` |
| Desktop shell | Tauri `2` (`@tauri-apps/cli` `2.12.4`), Rust `1.98.1` (`reqwest`, `updater`, `clipboard-manager`, `opener`) |
| Quality & Tests | `oxlint` `1.81.0`, `e2e` `0.23.1`, Node test runner (`node --test`), `cargo test` |

## Project Structure

```text
.
├── .github/workflows/   # Tag-triggered Windows and Linux release pipeline
├── public/              # Static icons, logo, and subsetted Inter font files
├── scripts/             # Verification guards, release scripts, and unit tests
├── server/              # Vite middleware for /api/auth/* and /api/price/eth-usdt
├── src/
│   ├── components/      # Shared UI, layout chrome, dither charts, and vendored shadcn/ui
│   ├── config/          # Route table, sidebar derivation, chains, and swap assets
│   ├── hooks/           # Long-running batch flows, scans, and updater hook
│   ├── lib/             # OpenSea, Seaport, Scatter, Relay, PnL, IndexedDB, and transport
│   └── pages/           # 12 route pages mirroring the URL hierarchy
├── src-tauri/           # Tauri v2 desktop shell, Rust commands, capabilities, and tests
└── tests/               # Mocked and live headless-browser E2E suites
```

## Quick Start

### Prerequisites

- **Node.js** `^20.19` or `>=22.12` and npm (required for web mode and builds)
- **Rust** `1.98.1` (only needed to compile the Tauri desktop app)
- **Desktop runtime** — Windows x64, or Linux x86_64 (Ubuntu 24.04+ / Debian 13+) with FUSE2

### 1. Clone and install

```bash
git clone https://github.com/K4nes/Velox.git
cd Velox
npm ci
```

All dependencies install into `node_modules` and unlock the local build and test tools.

### 2. Start the web console

```bash
npm run dev
```

The app opens at `http://localhost:5173` on `/mint/tasks` with the local `/api` routes active.

### 3. Configure providers and wallets

1. Open **Settings** and add your OpenSea API key (required for OpenSea pages), CoinMarketCap key (for live ETH/USDT pricing), and Alchemy or Ankr RPC keys per chain.
2. Open **Wallet Profiles**, import wallets into folders, and pick your active chain.

### 4. Optional: Build the desktop app

```bash
npm run build:desktop
```

Produces an unsigned Windows NSIS installer or Linux AppImage under `src-tauri/target/release/bundle/`. For signed releases and auto-updates, see the [Release Runbook](RELEASES.md).

### Environment Variables

All runtime API keys live in **Settings → Connections**. Environment variables are optional and only apply to local development, live tests, or signed desktop releases:

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `CMC_API_KEY` | No | *(none)* | Dev-server fallback for `/api/price/eth-usdt` when no key is stored in Settings. |
| `TAURI_SIGNING_PRIVATE_KEY` | Release only | *(none)* | Minisign private key path or contents used by `release:desktop` and `release:linux`. |
| `VELOX_ALLOW_NON_BASELINE` | No | `0` | Set to `1` to run `release:linux` outside Ubuntu 24.04 / Debian 13 for local testing. |
| `E2E_*` (`.env.e2e.local`) | Live tests only | *(none)* | Credentials and target slugs for `test:e2e:live` and `test:e2e:mint`. |

If all environment variables are omitted, `npm run dev`, `npm run build`, and `npm run verify` still work in full; the installed desktop app reads keys exclusively from Settings.

## Verification

| Command | Description |
| --- | --- |
| `npm run verify` | Full local gate: guard scripts, `build`, `typecheck:test`, `lint`, `test:release`, and `test:e2e`. |
| `npm run build` | Type-check (`tsc -b`) and build the production bundle (`vite build`). |
| `npm run typecheck` | Type-check application source with the local toolchain guard. |
| `npm run typecheck:test` | Type-check `tests/` and E2E configs against `tsconfig.test.json`. |
| `npm run lint` | Run `oxlint` across the repository. |
| `npm run test:release` | Run Node unit tests for release manifests, signatures, and pure state stores. |
| `npm run test:e2e` | Run the mocked headless-browser E2E suite (starts its own Vite server). |
| `cargo test --manifest-path src-tauri/Cargo.toml` | Run Rust integration tests for the Tauri commands (requires `dist/` from `npm run build`). |

## Documentation

| Document | What it covers |
| --- | --- |
| [Project Rules](RULES.md) | Component, routing, layout, UI scale, and E2E assertion conventions. |
| [Release Runbook](RELEASES.md) | Versioning, tagging, Windows/Linux signing, and desktop updater flow. |
| [Commit Rules](COMMIT.md) | Conventional Commit format and test-evidence footer requirements. |
| [Review Rules](REVIEW.md) | Code review priorities, defect standards, and evidence rules. |
| [Agent Guide](AGENTS.md) | Command reference, verification ladder, and storage/architecture invariants. |
| [Changelog](CHANGELOG.md) | Release history and unreleased changes. |

## License

Licensed under the [MIT License](LICENSE) © 2026 K4nes. Bundled Inter and Geist fonts are licensed under SIL OFL-1.1.
