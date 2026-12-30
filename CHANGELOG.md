# Changelog

All notable changes to this project are documented here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the
project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html). Entries
come from the Conventional Commit history (`COMMIT.md`).

## [Unreleased]

## [0.5.0] - 2026-12-30

### Added

- Chain-aware FCFS mint mode (`mintMode: 'fcfs'`) with ordering policies for Ethereum,
  Base, Robinhood, ApeChain and Ink, `ChainClock` fire timing, local public SeaDrop
  calldata encoding with API fallback, parallel prepare/pre-sign/burst sends,
  multi-endpoint raw transaction racing, ERC-20 pre-approval before open, same-nonce
  fee-bumped replacements and chain-aware `MintPanel` settings ([#187]).
- Provider-first WebSocket clock (`src/lib/chain/ws-clock.ts`) that resolves block
  subscriptions from configured RPC providers (Alchemy, Ankr) before falling back to
  chain defaults and HTTP polling, wires WS head updates into FCFS arming and allows
  WS/sequencer hosts in the Tauri CSP ([#187]).
- App Shell RPC latency indicator (`HeaderRtt`) in `AppHeader` showing live RTT
  telemetry in a pill and popover ([#187]).
- `npm run verify:changed` (`scripts/changed-e2e.mjs`) to run the verification gate over
  only the browser tests reached by the diff from `origin/main` ([#189]).

### Changed

- `npm run verify` runs `build`, `typecheck:test`, `lint`, `test:release` and `test:e2e`
  in parallel after the guard scripts and stops remaining steps on the first failure
  ([#189]).
- Split the Scatter E2E suite into four focused files (`scatter.e2e.ts`,
  `scatter-allowance.e2e.ts`, `scatter-runtime.e2e.ts`, `scatter-task.e2e.ts`) with
  shared helpers in `tests/support/scatter.ts`, and shortened waits in `summary.e2e.ts`
  and `mint-latency.e2e.ts` ([#189]).
- `.github/workflows/release.yml` runs independent Windows and Linux prep steps in
  parallel before the build starts ([#189]).

### Removed

- Live E2E test suites (`tests/*/live/*.e2e.ts`), `e2e.live.config.ts` and the
  associated live-env helper scripts (`scripts/check-live-env.mjs`,
  `scripts/live-env.mjs`, `scripts/live-env.test.mjs`) ([#188]).

## [0.4.7] - 2026-12-28

### Added

- Cross-screen operator handoffs: an Eligibility result opens Mint Tasks with the
  collection and wallets filled, and Portfolio row actions open Bulk Sell, Instant Sell or
  Transfer with the collection, wallets and selected tokens prefilled
  (`src/lib/navigation/handoff.ts`). The handoff clears its history state so a reload does
  not apply it twice.
- Instant Sell and Transfer confirm with a 1.2s hold-to-confirm button
  (`HoldConfirmButton`), so one stray click cannot start a batch.
- Table row actions reveal on intent (`IntentSurface` / `IntentActions`): hover,
  `focus-within` or the selected row shows them, and touch layouts keep them visible.
- Swap warns when several wallet records share one address and offers `Remove duplicates`
  to keep one record per address before quoting the batch.
- Monthly and Lifetime PnL record deletion offers a Sonner `Undo` toast that restores the
  removed record into IndexedDB.

### Changed

- The UX v2 redesign in the dark-only `b3ZgkpUXvk` zinc OKLCH palette: a cyan/teal
  `--chart-1` to `--chart-5` ramp (`color="cyan"` in `dither-kit`), Geist Variable headings
  (`--font-heading`), 40px `thead` rows with `px-4` cell insets, dot-free status pills and
  radius tokens derived from `--radius`. The light theme and its toggle are gone.
- Promoted screen patterns: the Portfolio identity bar, Lifetime PnL editorial hero,
  Settings Data action row and page-level Bulk Sell mode toggle (`Create listings` /
  `Cancel listings`).
- Shared component extractions: `PanelHeader` is the one 48px card header bar (also used
  inside `HeldInventoryHeader`), `CollectionScanBar` owns the shared scan bar and the
  default collection field label/placeholder, `SegmentedControl` powers accessible
  segmented groups (Mint mode, Swap slippage tolerance, PnL Card format), and
  `usePortfolioHandoff` applies a Portfolio row-action handoff once a batch page is idle.
- Polished Swap A2 composer (origin/sell and destination/buy grid with reverse button,
  wallet and slippage strip) and Mint Tasks pill dock (`TaskList` card with per-task pill
  tabs, `‹`/`›` scroll buttons on overflow and `+ New task`).
- `Check` is an outline button on every scan bar, leaving one primary CTA per view.

## [0.4.6] - 2026-12-27

### Fixed

- Instant Sell and Bulk Sell resolve the Seaport conduit controller through
  `information()` instead of the non-existent `conduitController()` selector,
  fixing on-chain reverts when approving offers or listings with a non-zero
  conduit key ([#184]).

### Changed

- Code-split non-landing routes with lazy loading and sidebar hover/focus
  preloading, defer startup update checks past first paint, and hide the
  desktop window until initial page load finishes ([#183]).
- Speed up CI release builds with Rust toolchain ordering before caching,
  Tauri tool caching, trimmed Linux apt dependencies, stripped release
  symbols, and zstd level 19 AppImage repacking ([#183]).
- Upgrade the E2E harness (`e2e@0.26.1`, `@e2e-dev/web@0.17.2`) and safe
  minor/patch dependencies, and add `npm run check:seaport` and
  `npm run check:deps` maintenance checks ([#184]).

## [0.4.5] - 2026-12-27

### Fixed

- Instant Sell supports OpenSea collection offers routed through Seaport
  `matchAdvancedOrders` with a seller counter-order and ERC-20 fees, validating
  both orders, criteria resolvers, fulfillment bounds, recipient, and the
  counter-order conduit key ([#174]).
- Same-day PnL rechecks preserve the stored `ethPriceUsd` quote when replacing
  a complete record without a fresh quote ([#176]).
- Transfer runs report the replacement transaction hash on replaced receipts
  instead of the original hash ([#176]).

## [0.4.4] - 2026-12-23

### Fixed

- The Linux AppImage builds on Ubuntu 24.04 with WebKitGTK 2.52, so it opens
  the IndexedDB metadata version 2 that WebKitGTK 2.54 writes. The 0.4.1 to
  0.4.3 AppImages bundled WebKitGTK 2.50, which rejects that database with
  "Unable to establish IDB database file". A profile written by a 2.54 build,
  such as a local CachyOS build, needs 0.4.4. The Linux baseline is now Ubuntu
  24.04 or Debian 13.

## [0.4.3] - 2026-12-23

### Fixed

- The first launch after an in-app update retries the IndexedDB open while
  WebKitGTK still holds the database in the exiting process, instead of landing
  on the wallet storage error.

## [0.4.2] - 2026-12-23

### Added

- Ink (chain 57073) is a supported chain: wallet balances, transfer, listings,
  offers, swap through Relay and mint all accept it, with the public Gelato RPC
  as the fallback and an Alchemy endpoint template in Settings. Ankr serves no
  Ink endpoint. PnL is unavailable on Ink because the Blockscout API sits behind
  a Cloudflare challenge.

## [0.4.1] - 2026-12-01

### Fixed

- The AppImage ships a desktop entry the release baseline accepts. `Version=1.5` is newer
  than the `desktop-file-utils` 0.26 on the Ubuntu 22.04 runner, which rejected it after the
  build, so the 0.4.0 tag produced no Linux artifact. The entry states 1.4, and the tag job
  validates the generated entry before the build instead of only the copy inside the AppDir
  afterwards.

## [0.4.0] - 2026-12-01

### Added

- A Linux AppImage build and release path. `npm run build:desktop` produces
  `Velox_<version>_amd64.AppImage` on Linux; a `vX.Y.Z` tag builds a portable AppImage on
  Ubuntu 22.04, signs it with the updater key, writes `latest-linux.json`, and uploads it
  to the same draft release as the Windows installer. The AppImage carries its desktop
  entry, AppStream metadata, `X-AppImage-Version` and `hicolor` icons, and updates through
  the existing in-app updater. Supported baseline: Ubuntu 22.04+/Debian 12+ on x86_64; not
  Ubuntu 20.04/Debian 11.
- A `scatter.art` collection URL loads on the Mint page: the collection resolves, its mint
  lists fill the Mint Stage picker under their own names, each price reads in the currency
  its list states, a list with no end or no cap reads as what it is, and a chain Velox
  cannot sign for is refused by name. Start Mint on a Scatter task names the missing step
  instead of building a transaction ([#121]).
- Check on a Scatter task builds the mint for each selected wallet before anything is
  signed: a token allowance or a missing token ID blocks the row and disables Start, and
  any other refusal fails the row. The error detail opens from a `Logs` link in the status
  cell, so the table keeps its four columns and the panel keeps no second copy. Changing
  the Mint Stage clears the verdict and probes the new list ([#125]).
- Check reads an ERC-20-priced Scatter build's token, spender, wallet balance and
  allowance, then marks each row Eligible, Needs approval, Blocked or Failed. An
  allowance-short row disables Start and arming, the log names the token, amount, spender,
  balance and allowance, and the Cost panel prices the task in that token. A native list
  keeps its old path and reads neither balance nor allowance; Check sends no transaction
  ([#135]).
- Start Mint and arming accept a Needs approval row: the run re-reads each wallet's token
  balance and allowance, shows Approving while an exact-amount approval is in flight, waits
  for its receipt, then sends the mint. A short balance fails the row before gas, a failed
  approval stops the mint, and the execution log keeps both hashes and the stage that
  failed. Two allowance entries approve in sequence, and a native list still sends no
  approval. A Failed row refuses the start until the next Check, a re-check keeps the
  approval hash of the failed run, and Stop records what the run left behind ([#136]).
- A Scatter task carries a Token ID. A `scatter.art/c/{slug}/{tokenId}` URL fills the
  field, a typed ID works without a token page, and the ID reaches the Scatter mint
  request so an ERC-1155 edition mints on its own. Changing the token clears the earlier
  verdict and prepared calldata, an ERC-721 task sends no token, and an OpenSea task gains
  no field ([#123]).
- Start Mint sends a Scatter mint: the build Check probed becomes the transaction on each
  selected wallet, an ERC-721 collection mints with no token field, and a list Velox
  cannot price is refused before any wallet signs ([#122]).
- The installed window may call `api.scatter.art`, so a Scatter collection and its mint
  lists load in the packaged app as they do in the browser. The policy names that host
  and leaves every other directive unchanged ([#151]).

### Changed

- Swap still quotes through Relay's deprecated `/quote/v2`. `/quote/v3` needs an API key
  the app does not hold, so the migration waits for that credential rather than a path
  change.
- The Linux release AppImage is repacked with 1 MiB zstd blocks at level 22 and
  re-signed after the repack, because the stock 128 KiB blocks measured 116.6 MB
  locally and the release targets under 100 MB. The repacked local artifact
  measured 106.9 MB; the Ubuntu 22.04 release job measures the shipped one.
- The Mint summary names the scope of every row: quantity per wallet, unit price, total
  NFTs with the wallet count, and estimated cost. Unit size multiplies the NFT total
  ([#124]).
- The five read-only collection fields (Bulk Sell, Instant Sell, PnL card, Portfolio,
  Transfer) answer a `scatter.art` URL with "Scatter is mint-only in Velox — mint it from
  the Mint page." instead of failing a provider read, and their label reads `Collection
  URL` without naming a provider. The two Mint cards keep both names, because both work
  there ([#131]).
- The repository gate is one command. `npm run verify` runs the checks, the build, the
  release unit tests and the browser suite; a worktree behind its upstream fails it, and
  the build, the release scripts and the browser suite refuse to start without a local
  install. The release runbook now lives in `RELEASES.md`.

### Removed

- The custom RPC provider option. Settings now offers only Alchemy and Ankr; the
  endpoint URL is the provider's own, and an arbitrary URL is no longer a supported
  connection. Version 7 of the local database deletes retired provider rows and
  rewrites surviving endpoints to their provider template; a chain left without an
  endpoint falls back to `src/config/chains.ts`. A deleted row's provider key is not
  carried into another provider (a QuickNode key only works on QuickNode's host).

### Fixed

- The Monthly PnL chart accumulates within the month, so a 15 ETH baseline and a
  12 ETH change draw 15 then 27 instead of two separate daily spikes. Lifetime Best
  and Worst withhold a ranking until two comparable months exist; a month that mixes
  wallet sets is not ranked at all, a narrowing or disjoint change across months hides
  the cumulative chart instead of summing two positions while widening the selection
  keeps it, and the header names its figure the latest net.
- The Transfer Status column uses short states (`Available`, `Checking`, `Sending`,
  `Sent`, `Unavailable`, `Unsupported`, `Empty`, `Failed`, `Unconfirmed`) and keeps
  the full reason in the tooltip.
- A swap batch refuses two saved records that share one address before any quote or
  send, because both passed the per-record balance check and the second swap would
  spend a balance the first already spent. A repriced replacement is now indexed and
  linked by its replacement hash instead of the original hash that never mined, and
  the Swap rail shows the minimum received, price impact and Relay fee the quote
  supplies. An approve step must call the sell token's own contract with a positive
  allowance before it can be signed, and its label names the spender.
- Listing and instant-sell approvals are checked before a wallet signs: the listing
  response's `setApprovalForAll` calldata is decoded and its operator must be the order's
  Seaport or the conduit resolved on chain from the order's key, an order's named
  protocol must be a known Seaport whose EIP-712 domain matches it, an approval must
  target a selected token's contract, and an offer whose protocol is not a known
  Seaport never reaches an approval. Cancel listings drops rows
  read for another collection and refuses to submit until the current read is ready, a
  listing the API reports as non-`ACTIVE` is not cancellable, instant sell fills the held
  units against the bid's depth and leaves a partial fill sellable, and the price route
  redacts the CoinMarketCap key from provider error copy.
- External links open in the operator's default browser from the installed app. The
  webview denies the new window a `target="_blank"` anchor asks for, so the Tx Hash link,
  the OpenSea link beside a Bulk Sell order hash and the Portfolio token links now hand
  their URL to the OS through the opener plugin; the browser lane keeps opening a new tab.
- An armed mint survives a route change: the schedule runs from module scope, so leaving
  the page no longer cancels it. A stage retires only while a broadcast can still land, so
  a reverted or replaced receipt frees it for Check and Start, receipts read the
  nonce-slot replacement hint, and stage liveness follows chain time rather than the tab's
  clock ([#156]).
- A provider restored after a delete survives its next Save: the tombstone clears once the
  loader sees the row back, and a Save the race suppresses reports it and drops the draft.
  Wallet-profile tiles count unique lowercased addresses and note a row repeated across
  folders, an imported key is matched by its normalised form instead of duplicating a
  checksummed row, an API key copies through the in-app clipboard command, and a backup
  download names the file it started ([#162]).
- The Linux app relaunches into the version it just installed, because the window may now
  call the process restart the updater asks for, and its desktop entry is named after the
  GTK application id, so the application menu, the updater and the running window agree
  ([#152], [#155]).

## [0.3.0] - 2026-11-14

### Added

- Every page keeps its setup across a route change: the collection URL, the wallets, the
  filter, the sort, the selection, the destination, the swap draft and its resolved quotes,
  the offer book and currency, the eligibility result, and every mint task with its active
  row. A scan or run still in flight keeps reporting after the round trip, and a reload
  still starts fresh ([#115]).
- The Bulk Sell rail has a second tab, `Cancel listings`. It reads the active orders of the
  selected wallets on the collection, withdraws the ones left checked in one click, signs
  each cancel with its own offerer wallet, and reports the window in which a buyer can still
  fill a withdrawn order ([#113]).
- The order hash on a listed row is copyable and opens the token's page on OpenSea. It is an
  order hash, not a transaction hash, so no explorer link is built from it ([#113]).
- A Velox menu on right-click, with Copy and Paste. Copy takes the field's selection, then
  the page's, then the whole value; Paste inserts through the field's own insertion command,
  so React's state stays in step. Paste reads the clipboard through the in-app command,
  because the webview answers every `navigator.clipboard.readText` with a native permission
  dialog ([#104]).

### Changed

- The four held-NFT pages share one header: one shape, one count rule, named filter inputs,
  and a live region that announces the scan rather than the run ([#103]).
- `RULES.md` states the panel-header layout once, and its example now matches it ([#102]).

### Fixed

- Cancel listings reads active orders from the collection endpoint OpenSea kept after
  removing the chain-scoped one, so the tab no longer fails with `Method Not Allowed`
  ([#117]).
- A mint run claims the shared run slot. Another batch flow refuses to start while it signs,
  and an abort now reaches the wallet loop instead of being ignored ([#115]).
- Instant sell keeps wildcard collection offers instead of dropping them, keeps the offer
  rail inside the viewport, refreshes each offer's age on the minute, and no longer prints
  the earliest-expiry line twice ([#98]).
- The inventory body scrolls on the table pages and on the portfolio page: the page shell
  is pinned to the viewport instead of growing with its content ([#106], [#107]).

## [0.2.0] - 2026-11-13

### Added

- The installed app runs under an explicit content-security policy. It names the OpenSea,
  Relay, chain-RPC, Alchemy, Ankr and Blockscout endpoints the window calls, the Iconify
  and OpenSea image hosts, and nothing else, so the CoinMarketCap host stays out because
  the quote happens in Rust ([#77]).
- The three in-app commands sit under an application ACL manifest, and one capability
  grants the core defaults, the updater and those commands to the main window alone. A
  command no capability grants is rejected at runtime ([#77]).
- Pushing a `vX.Y.Z` tag runs a release workflow that builds the signed installer, checks
  `latest.json` against it, and opens a draft release for a person to publish. The job
  fails instead of shipping an unsigned installer when its signing secrets are missing.
- The PnL card prices its USD figure in the installed app. The operator's CoinMarketCap
  key reaches an in-app command that keeps the route's statuses, caches a quote per key
  for a minute, and bypasses the cache for a probe. With no key the card asks for one and
  links to Settings instead of reporting a request error ([#75]).
- Settings exports wallets, folders, provider connections and PnL records as one versioned
  JSON file and imports it back, so a fresh install starts with the operator's data. The
  import previews the counts it found, refuses a document from a newer version or a damaged
  one, and writes nothing until it is confirmed. Settings also states that uninstalling with
  "delete app data" ticked deletes the wallets ([#76]).
- The installed app signs in to OpenSea with no dev server behind it. The sign-in nonce and
  the token exchange run as in-app commands that keep the relay route's statuses, messages,
  cookie handling and single entitlement retry, and the web lane keeps signing in through
  its mocked route ([#74]).
- A signed Windows installer and an in-app update. `npm run release:desktop` builds the
  NSIS installer with its updater signature and writes `latest.json`; an installed copy
  offers the newer version on launch and installs it in place, keeping wallets, folders
  and PnL records (#78).
- Authenticode signing when `VELOX_WIN_CERT_THUMBPRINT` is set. With no certificate the
  build still produces a working installer, and the SmartScreen warning on first run is
  expected.
- `npm run release:verify` re-checks the artifacts and `npm run test:release` covers the
  manifest logic.

### Fixed

- The sidebar reports the package version instead of a hardcoded `v1.0.0`.

## [0.1.2] - 2026-11-11

### Added

- An E2E suite. `tests/` holds a mocked lane that covers the pages with a headless browser
  (`npm run test:e2e`) and a live lane against real wallets, drops and providers
  (`npm run test:e2e:live`, `npm run test:e2e:mint`), configured by `e2e.config.ts` and
  `e2e.live.config.ts` ([#34], [#35], [#42]).

### Changed

- The library moved to one folder per domain in `src/lib/` and `src/hooks/` (#46 to #69). No behaviour changes.
- A transaction hash renders as an underlined `Tx Hash` link on mint tasks, transfer, instant
  sell and swap, so the explorer is one click away instead of a masked string.

## [0.1.1] - 2026-11-09

### Changed

- Mint broadcasts run two wallets at a time and receipt waits four at a time, so a
  batch no longer serializes every wallet's network round trip.
- The live mint guard passes OpenSea's pre-open 409 through to the app; only the
  open-time 200 is validated.

### Fixed

- The armed mint fires at the stage open even when the pre-open prepare request is
  rejected, and the prepare no longer races the open fire.
- Arm waits sleep in bounded steps, so a stage more than 24 days out no longer
  overflows the timer.
- Eligibility matches stage UUIDs across dashed and undashed formats.

## [0.1.0] - 2026-11-08

First release. Everything below was built before the repository had tags, so it is
consolidated into a single entry.

### Added

- Mint workspace (`/mint/tasks`): a task queue per wallet, a stage picker, a quantity
  ceiling read from OpenSea, and Start Mint that arms a task and fires when the stage
  opens, timed against chain block time.
- Eligibility page (`/mint/eligibility`): SIWE sign-in per wallet, per-stage eligibility,
  price and cap, and saved snapshots.
- PnL card (`/pnl/card`): collection card with a live ETH/USDT quote, portrait and
  landscape layouts, uploaded images, and PNG export.
- Monthly PnL (`/pnl/monthly`): records stored in IndexedDB, with delete and in-place
  replacement of a re-check.
- Lifetime PnL (`/pnl/lifetime`): aggregate position with a persisted PnL split.
- Portfolio (`/portfolio`): holdings scan through OpenSea with OpenRarity ranks.
- Bulk Sell (`/bulk-sell`): Seaport listing plan across wallets at one price, run two
  wallets at a time.
- Instant Sell (`/instant-sell`): collection offers, a per-wallet offer ladder, and
  fulfillment encoding.
- Transfer (`/transfer`): ERC-721 and ERC-1155 transfers from many wallets to one
  destination, with grouped selection.
- Swap (`/swap`): Relay quotes, approvals, WETH wrap and unwrap, and per-wallet amounts.
- Settings (`/settings`): provider connection registry for OpenSea and CoinMarketCap
  credentials and per-chain RPC endpoints, with probes.
- Wallet Profiles (`/wallet-profiles`): folder groups, wallet import, and the active
  chain.
- Local API: OpenSea SIWE sign-in (`/api/auth/nonce`, `/api/auth/token`) and a
  CoinMarketCap price route cached for 60 seconds and keyed per credential.
- Theme provider, sidebar layout, and the shared UI primitives the pages build on.

### Changed

- Router and sidebar derive from one route table ([#24]).
- Migrations run from a version-keyed table ([#23]).
- One store hook is shared across snapshots, wallets and PnL ([#22]).
- The balance cache key is built in one place ([#21]).
- Fixed retry and pacing sleeps got names ([#20]).
- Shared table furniture is extracted from the batch pages ([#25]).
- Every async read goes through one epoch hook and one preamble ([#26]).
- Every error message routes through one redacting converter ([#29]).

### Fixed

- Instant sell ticks the sale plan's clock with the offer ladder ([#28]).
- A missing USD figure is reported only when none is shown ([#28]).
- A finished swap run shows its received total in its own token ([#27]).
- A finished run keeps its progress fields ([#27]).
- The eligibility check marks itself running before the target read ([#26]).
- The run status error line is gated on presence ([#25]).
- `use-store` keeps its reader stable across renders ([#22]).
- Target read failures route through the error converter ([#29]).

[Unreleased]: https://github.com/K4nes/Velox/compare/v0.4.7...HEAD
[0.4.7]: https://github.com/K4nes/Velox/compare/v0.4.6...v0.4.7
[0.4.6]: https://github.com/K4nes/Velox/compare/v0.4.5...v0.4.6
[0.4.5]: https://github.com/K4nes/Velox/compare/v0.4.4...v0.4.5
[0.4.4]: https://github.com/K4nes/Velox/compare/v0.4.3...v0.4.4
[0.4.3]: https://github.com/K4nes/Velox/compare/v0.4.2...v0.4.3
[0.4.2]: https://github.com/K4nes/Velox/compare/v0.4.1...v0.4.2
[0.4.1]: https://github.com/K4nes/Velox/compare/9f32d71...v0.4.1
[0.4.0]: https://github.com/K4nes/Velox/compare/v0.3.0...9f32d71
[0.3.0]: https://github.com/K4nes/Velox/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/K4nes/Velox/compare/v0.1.2...v0.2.0
[0.1.2]: https://github.com/K4nes/velox/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/K4nes/velox/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/K4nes/velox/releases/tag/v0.1.0
[#20]: https://github.com/K4nes/velox/pull/20
[#21]: https://github.com/K4nes/velox/pull/21
[#22]: https://github.com/K4nes/velox/pull/22
[#23]: https://github.com/K4nes/velox/pull/23
[#24]: https://github.com/K4nes/velox/pull/24
[#25]: https://github.com/K4nes/velox/pull/25
[#26]: https://github.com/K4nes/velox/pull/26
[#27]: https://github.com/K4nes/velox/pull/27
[#28]: https://github.com/K4nes/velox/pull/28
[#29]: https://github.com/K4nes/velox/pull/29
[#34]: https://github.com/K4nes/velox/pull/34
[#35]: https://github.com/K4nes/velox/pull/35
[#42]: https://github.com/K4nes/velox/pull/42
[#74]: https://github.com/K4nes/Velox/issues/74
[#75]: https://github.com/K4nes/Velox/issues/75
[#76]: https://github.com/K4nes/Velox/issues/76
[#77]: https://github.com/K4nes/Velox/issues/77
[#98]: https://github.com/K4nes/Velox/pull/98
[#102]: https://github.com/K4nes/Velox/pull/102
[#103]: https://github.com/K4nes/Velox/pull/103
[#104]: https://github.com/K4nes/Velox/pull/104
[#106]: https://github.com/K4nes/Velox/pull/106
[#107]: https://github.com/K4nes/Velox/pull/107
[#113]: https://github.com/K4nes/Velox/pull/113
[#115]: https://github.com/K4nes/Velox/issues/115
[#117]: https://github.com/K4nes/Velox/pull/117
[#125]: https://github.com/K4nes/Velox/issues/125
[#135]: https://github.com/K4nes/Velox/issues/135
[#136]: https://github.com/K4nes/Velox/issues/136
[#120]: https://github.com/K4nes/Velox/pull/120
[#123]: https://github.com/K4nes/Velox/issues/123
[#124]: https://github.com/K4nes/Velox/issues/124
[#121]: https://github.com/K4nes/Velox/issues/121
[#122]: https://github.com/K4nes/Velox/issues/122
[#131]: https://github.com/K4nes/Velox/pull/131
[#151]: https://github.com/K4nes/Velox/pull/151
[#152]: https://github.com/K4nes/Velox/pull/152
[#155]: https://github.com/K4nes/Velox/pull/155
[#156]: https://github.com/K4nes/Velox/pull/156
[#162]: https://github.com/K4nes/Velox/pull/162
[#174]: https://github.com/K4nes/Velox/pull/174
[#176]: https://github.com/K4nes/Velox/pull/176
[#183]: https://github.com/K4nes/Velox/pull/183
[#184]: https://github.com/K4nes/Velox/pull/184
