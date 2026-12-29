# Project Rules

Conventions for this repository, as decided during the build. Follow them unless a
request says otherwise.

**Contents.** [Components](#components) · [Pages and routing](#pages-and-routing) ·
[Editing `ui/`](#editing-ui) · [UI conventions](#ui-conventions) · [Theme](#theme) ·
[Verification](#verification) · [E2E live data and mocks](#e2e-live-data-and-mocks)

Read the section a change touches, not the whole file. Under **UI conventions** there is one
heading per shape: [Type scale](#type-scale), [Page shell](#page-shell),
[Panel header](#panel-header), [Scan bar](#scan-bar), [Table](#table), [Rail](#rail),
[Controls](#controls), [Stat tile](#stat-tile),
[Promoted patterns](#promoted-patterns),
[Deliberate exceptions](#deliberate-exceptions).

## Components

### One folder for library components: `src/components/ui/`

Both CLIs depend on it:

- `npx shadcn@latest add <name>` writes to the `ui` alias in `components.json`
- `npx @animate-ui/cli@latest animate <name>` looks for "their file names in your ui folder"


### Adding a component: two steps, one breath

```bash
npx shadcn@latest add <name>        # writes to src/components/ui/
npx @animate-ui/cli@latest animate <name>   # swaps the primitive for Animate UI's
```

Preview first with `npx @animate-ui/cli@latest animate <name> --dry-run`.
Animate UI has no primitive for every component (`button`, `card`, `input`,
`separator`, `skeleton`); `animate` correctly leaves those alone.

### Folder responsibilities

| Folder | Contents | Rule |
| --- | --- | --- |
| `components/ui/` | library components (shadcn + Animate UI) | vendored; edit only what belongs to every instance |
| `components/layout/` | page chrome: `app-layout`, `app-header`, `app-sidebar`, `app-context-menu` | wraps every route |
| `components/motion/` | animated interaction primitives: `clipped-tabs`, `desktop-submenu`, `hold-confirm-button`, `intent-surface` | shared motion; no theme provider |
| `components/dither-kit/` | dithered chart primitives (`area-chart`, `tooltip`, `sparkline`, …) | different vendor; imported by the PnL pages |
| `pages/` | route components | mirrors the URL structure |
| `pages/<feature>/` | a page's own components | colocate while there is one consumer |
| `components/<name>.tsx` | a shared component used by several pages (e.g. `wallet-select.tsx`, `panel-header.tsx`, `collection-scan-bar.tsx`, `segmented-control.tsx`, `held-inventory-header.tsx`, `confirm-dialog.tsx`, `reicon-frame.tsx`) | not in `ui/`, not in `layout/` |

Promote a colocated component to `components/` once a second page in the same domain
uses it. `wallet-select.tsx` is already there — it is expected on many pages.

`summary-row.tsx` is the shared hierarchy for a muted label and a medium value. A rail
whose hierarchy differs, such as the Mint summary's muted values and bold total, keeps a
local row component and does not force the shared component's styling.

### Imports in our own files

Use named imports, not `React.*`:

```tsx
import { useMemo, useState } from 'react'   // preferred
const [open, setOpen] = useState(false)
```

## Pages and routing

### Pages mirror the URL

```
/mint/tasks          → src/pages/mint/tasks.tsx
/mint/eligibility    → src/pages/mint/eligibility.tsx
/portfolio           → src/pages/portfolio.tsx
```

A route with sub-pages gets a folder. A route without sub-pages stays a flat file —
wrapping one file in its own folder adds depth for nothing.

### Routes live in one table

`src/config/routes.tsx` holds the single route table: every entry carries a `path`, a
`title`, an icon and an element. `src/router.tsx` builds the router from that table with
`createBrowserRouter` and derives `handle: { title }` per route, and `config/nav.ts` derives
the sidebar from the same table. A route written into `router.tsx` by hand is not a route;
the file maps the table.

A data router is required: `handle` and `useMatches` (used by `app-header` to read the page
title) do not work with `<BrowserRouter>`.

Each entry carries its title:

```tsx
{ path: '/mint/tasks', title: 'Tasks', icon: ListChecks, element: <MintTasksPage /> }
```

### Layout is a route layout

`AppLayout` renders `<Outlet />`; pages are child routes. It takes no props — the
title comes from the matched route.

### Active state comes from the URL

Never hardcode `isActive` in `config/nav.ts`. Derive it:

```tsx
<SidebarMenuButton asChild isActive={pathname.startsWith(item.to)}>
  <NavLink to={item.to}>…</NavLink>
</SidebarMenuButton>
```

## Editing `ui/`

Files in `ui/` are vendored, but not read-only. Two kinds of change, two homes.

**One call site, or a look that belongs to a page.** Style it at the call site with
`className`, even when the same override appears on several pages.

```tsx
<TableHeader className="[&_tr]:bg-muted [&_tr]:hover:bg-muted">
<TabsTrigger value="check" className="focus-visible:ring-[1px]">
```

**Every instance, and repeating it at every call site is the worse trade.** Edit the
file in `ui/`. `autoComplete="off"` on `ui/input.tsx` is the worked example: it has to
hold for every input, and the one call site that forgets the prop is the bug the
default exists to prevent.

`shadcn add --overwrite` and `animate` re-run against the registry and would revert a
local edit. The command writes the named component and its `registryDependencies`, so one
re-add can rewrite several files. Diff every file the command reports as overwritten, not
just the one you named, and re-apply each edit.

## UI conventions

One component, one build. These values came out of a three-pass audit of the pages;
a page that differs is a bug, not a variant.

### Type scale

Stay on the app scale. Meta, labels and counts are 11px, values and control text are
`text-xs`, titles and panel headers are 13px, controls default to 14px. Nothing in a page
body goes below 11px, and no display size is introduced above the stat tile's 18px.

### Page shell

- Container: `flex flex-1 flex-col gap-4 p-6`. Three page kinds differ, each listed under
  Deliberate exceptions: the `mint/tasks` workspace, the 404 page and the `settings`
  master/detail page.
- The four table pages — `portfolio`, `bulk-sell`, `instant-sell`, `transfer` — add
  `lg:h-[calc(100svh-3rem)] lg:flex-none lg:min-h-0 lg:overflow-hidden` to that container, so
  the card body scrolls and the panel header stays put. Without it the whole page scrolls and
  the filter leaves the screen. `portfolio` carries more chrome than the other three, so that
  chrome — the collection card, the stat tiles and the rarity filter — sits in its own
  `min-h-0 overflow-auto` region and the table card keeps `min-h-56`, which gives the chrome
  the scrollbar on a short window instead of squeezing the table to nothing.
- The title lives on the route entry in `src/config/routes.tsx` and renders once, in
  `app-header`.
  Never repeat it as an `h1` in the body.
- Target is 1024px and up. Below that only the chrome collapses — the shell, the scan bar
  and the table + rail split. Dense stat grids may still step at `sm`/`md`.
- `mint/tasks` opens with a task dock card (`TaskList`, a shadcn `Card` dock in the
  `p-6 gap-4` workspace) holding per-task pill `TabsTrigger`s, `‹`/`›` outline scroll
  buttons when the row overflows, and `+ New task`; selecting a task swaps the workspace
  beneath it.

### Panel header

The bar at the top of a card that holds a table, a rail panel or a form.

```tsx
<PanelHeader
  title="Held NFT Inventory"
  badge={<Badge variant="secondary">0 items</Badge>}
  actions={<Input className="w-60" placeholder="Filter by token" />}
/>
```

48px tall, one divider, 16px inset, 13px semibold title. The title and its row count
are one group on the left; the filter, where the page has one, sits alone on the right.
The card that owns it: `gap-0 overflow-hidden py-0`.

`PanelHeader` (`src/components/panel-header.tsx`) is the single shared 48px card header
bar: it renders that `h-12 shrink-0 items-center justify-between gap-3 border-b px-4`
row from `title`, `badge`, optional `subtitle` and `actions` (plus `titleId` and
`className`). Cards across the app use it, and `HeldInventoryHeader` wraps it for the
inventory cards instead of repeating the markup. A title *inside* a card body is the same
13px semibold — not `CardTitle` (16px), not a bare `p` at body size.

### Scan bar

The "collection URL + wallets + action" card.

```tsx
<Card className="gap-3 p-4 lg:flex-row lg:items-end">
  <div className="flex flex-1 flex-col gap-1.5">
    <label className="text-xs font-medium">Collection URL</label>
    <Input />
  </div>
  <div className="flex flex-col gap-1.5 lg:w-[280px]" role="group">…WalletSelect…</div>
  <Button variant="outline" className="shrink-0">Check</Button>
</Card>
```

Visible 12px labels, controls at the `Input` default (32px), wallet column 280px. The
wallet field is labelled `Wallet` on every page. `mint/tasks` keeps this shape without a
wallet field — its wallets live in the config panel.

The read-only pages name no provider in the label, because a list of supported
marketplaces belongs in the docs. The two Mint cards label the field
`Collection URL or slug (OpenSea / Scatter)`, because both providers work there.

`CollectionScanBar` (`src/components/collection-scan-bar.tsx`) is the shared scan bar
component: it renders this card, the `Wallet` field (`WalletSelect`) and the outline
action button. Its `label` and `placeholder` default to `COLLECTION_FIELD_LABEL` and
`COLLECTION_FIELD_PLACEHOLDER` from `components/collection-field.ts`; the Mint pages pass
their Scatter-aware label and placeholder explicitly. A page that spells its own read copy
is caught by `scripts/check-collection-label.mjs`.

### Table

- Header row: `TableHead` in `ui/table.tsx` already provides `h-10 px-4 text-xs
  font-medium text-muted-foreground` — 40px tall, 16px insets, the muted label style.
  Cells use the same `px-4` inset. Call sites pass only width/alignment classes for a
  column, never redundant `px-3` or typography overrides.
- Status is a dot-free pill or label: a `Badge` (`variant="secondary"` with tone classes,
  as `EligibilityStatusBadge` does) or the tinted `RunStatusCell` label. No status dot
  spans, no icon before a status word.
- A table card opens with a 48px bar (`h-12 px-4`): title and row count where the page has
  them, the filter (`w-60`) where it has one. The pnl tables use the same bar for search
  and sort only. No table starts directly at the column labels.
- Empty body: one row spanning the full width, centred and muted. Its height is not
  standardised — see the deliberate exceptions.

### Rail

The fixed right-hand column of a workspace page.

```tsx
<div className="flex min-h-0 flex-1 flex-col gap-4 lg:flex-row">
  <Card className="min-w-0 flex-1 …">table</Card>
  <div className="flex w-full shrink-0 flex-col gap-4 lg:w-[300px]">cards</div>
</div>
```

300px at `lg` and up, full width below it: the rail never sits beside the table under `lg`.
`transfer` is the exception at 340px, because its rail carries the grouped selection; it sits beside the table at `xl` and stacks below it under `xl`.
The page-level CTA is the last card's footer — `mt-auto shrink-0 border-t p-4`, button
`h-10 w-full`.
A batch whose parameters live outside the rail, in the card above the table (`swap`), keeps
them there, but its CTA lives in the rail footer beside the blocked reason, run error, and
progress that decide whether it can be pressed. All four batch pages (`bulk-sell`,
`instant-sell`, `transfer`, `swap`) follow the rail footer rule.

`bulk-sell` puts its two modes in a page-level toggle above the scan bar instead of two
separate rails: a `TabsList` (`h-9`, two equal columns, `sm:w-[320px]`) labelled
`Create listings` and `Cancel listings`. Both tabs share the scan bar above and render
their own inventory table and rail body below it.

### Controls

| Role | Value |
| --- | --- |
| field label | `text-xs font-medium` |
| input / select | default `h-8` (32px) |
| filter input | `w-60` |
| filter row | `h-12` + `px-4` (the divider belongs to the bar above) |
| toolbar action | default (32px) |
| page-level CTA | `h-10` (40px) |

`SegmentedControl` (`src/components/segmented-control.tsx`) is the accessible segmented
button group (`role="group"`, `aria-pressed` buttons, `ariaLabelledBy`/`ariaLabel`,
optional `fullWidth` grid). Mint mode, Swap slippage tolerance and PnL Card format use it
rather than a `TabsList` or hand-rolled buttons.

Sort selects carry an `aria-label`; no visible `Sort:` prefix.

Wallet pickers: multi-select uses `Checkbox`; `single` renders native radios sharing one
`name`, so the browser exposes them as a single group. Don't wrap the list in
`role="radiogroup"` - the groups collapse, so that container holds no radio in the default
state. A checked radio never clears itself - don't write a deselect branch.

### Stat tile

Label `text-[11px] font-medium tracking-wide uppercase`, value `text-lg font-semibold`,
secondary `text-[11px]`. Page-level tiles use this scale; the three-up strip inside
`instant-sell` stays at 13px because it is a dense summary, not a headline.

### Promoted patterns

These came out of the UX v2 redesign and are the shape to copy when a page needs the same
job. They are page patterns, not vendored primitives.

- **Identity bar** (`portfolio`): one `min-h-16` card row (`flex-row flex-wrap
  items-center justify-between gap-4 px-4 py-3`). The left group holds the collection
  thumbnail (`size-9 rounded-lg`), a `font-heading text-sm font-semibold` name and its
  chain/marketplace badge; the right group holds the compact summary metrics (owned, best,
  floor, wallets). Its skeleton mirrors the same row.
- **Editorial hero** (`pnl/lifetime`): the top card (`p-5`) leads with the 11px uppercase
  label and the large `font-heading text-2xl font-semibold tabular-nums` cumulative figure,
  signed when positive, with the supporting stats beneath it.
- **Action row** (`settings/data-section`): a `h-14 px-4` bar in a
  `gap-0 overflow-hidden py-0` card, 13px semibold title on the left and the buttons on the
  right. It carries zero descriptive copy; a needed note goes in an `sr-only` span.
- **Hold to confirm** (`components/motion/hold-confirm-button.tsx`): `HoldConfirmButton`
  requires a 1200ms hold (`durationMs={1200}`) with a `clip-path` fill; pointer leave,
  blur, cancel or escape clears the hold. Instant Sell and Transfer use it for their batch
  CTA so one stray click cannot start a run.
- **Intent actions** (`components/motion/intent-surface.tsx`): wrap a row in
  `IntentSurface` and its secondary actions in `IntentActions`. Actions are hidden until
  hover, `focus-within`, or `active` (`data-intent-active="true"` on the selected row), and
  stay visible on touch (`hover: none`). Table rows, task rows, endpoint/key rows, wallet
  rows and PnL rows use this so the row keeps its name and value as the emphasis.
- **One primary CTA per view**: the scan bar's `Check` is `variant="outline"` (with a
  spinner while running), so the page's single default button stays the batch CTA in the
  rail footer. Do not promote `Check` back to the primary variant.

### Deliberate exceptions

Do not normalise these:

- `settings`: the provider master/detail split keeps both panes scrollable, so it pins a
  height only at `xl` (`xl:h-[calc(100svh-3rem)]`). Below `xl`, inside the 1024px target,
  the panes stack on purpose and the page scrolls; the left list gets a fixed height so its
  own body still scrolls.
- `mint/tasks`: `TaskList` renders as a shadcn `Card` dock (not a panel header) inside
  the `p-6 gap-4` workspace, with per-task pill `TabsTrigger`s, `‹`/`›` outline scroll
  buttons on overflow and `+ New task`; the collection bar and the run table
  (`src/pages/mint/run-table.tsx`) have no header bar.
- `mint/tasks`: the Mint Stage picker lists every stage in the drop, on purpose. OpenSea picks
  the stage server-side, so the picker is how the operator targets the stage they mean to mint
  and reads that stage's price and cap. It is a configuration choice, not a claim about which
  stage the endpoint will choose, and it must not be narrowed to the active stage.
- `mint/tasks`: a re-check keeps the stage the operator picked. Checking again re-reads the drop
  and the eligibility, but it must not move the picker: `check()` keeps `stageUuid` whenever the
  new drop still lists that stage and only falls back to the live one when it does not. Defaulting
  every check back to the live stage throws away the target the operator set up.
- `mint/tasks`: Start Mint is a countdown, not a gate. A stage that has not opened yet keeps
  Start Mint usable: pressing it arms the task, the button counts down against block time read
  from the chain RPC, never the desktop clock, and the mint runs by itself the moment the stage
  opens. Never disable Start Mint because the selected stage is not the live one; that turns a
  scheduled mint into a dead button. The endpoint mints whatever stage is live, so the armed run
  re-reads the drop at zero and sends only once the targeted stage is the live one.
- `mint/tasks`: the quantity ceiling is whatever OpenSea returns, never a constant in this app.
  Read it from `max_per_wallet` on the stage and `max_total_mintable_by_wallet` from the
  eligibility check, take the smaller non-zero value, and leave the input unbounded when neither
  has answered. Do not reintroduce a hardcoded 100 or any other ceiling.
- `mint/tasks`: a row that reached the chain keeps its record through every re-check. Its
  `mintedStages` list and its latest `txHash` survive a check whichever stage is selected, because
  dropping them hides a landing and re-arms the wallet on that stage. `mintableRow` retires a wallet
  for every stage in that list, since each stage carries its own cap. A row shows one attempt at a
  time: starting a new mint replaces `status` and `txHash`, but never the list.
- `mint/tasks`: FCFS mode is enabled and chain-aware. Switching `Mint Mode` to FCFS applies
  chain-policy defaults (builder-market on Ethereum, priority-snapshot on Base, arrival-fcfs on
  Robinhood/ApeChain, priority-fee on Ink), exposes FCFS fee/replacement/route controls in the
  advanced collapsible, and displays the active chain's ordering policy line.
- `mint/tasks`: no status line under the collection field. Tasks mint independently, so one task
  minting must never disable or explain another; check and mint failures surface as toasts, not
  as a bar under the URL. Do not reintroduce `Another task is minting` or `Drop is not minting`.
- `mint/tasks` is a workspace, not a document: `flex-1 flex-col gap-4 p-6`,
  `lg:h-[calc(100svh-3rem)] lg:min-h-0 lg:overflow-hidden`.
- The 404 page renders `<div className="p-6">` around its `Go to Tasks` link, and takes its
  title from the route.
- Empty states keep their page copy and their height. Use the shared components in
  `src/components/`: `BodyMessage` for an icon-and-copy message inside a batch inventory
  card body (`bulk-sell`, `instant-sell`, `transfer`), because it brings its own centring
  box, and `EmptyState` for a bare icon-and-copy column that the call site centres. Tables
  whose empty body is a single muted centred row (`portfolio`, `mint/tasks`,
  `mint/eligibility`, `wallet-profiles`) keep that shape.

## Theme

Velox is dark-only. `index.html` sets `<html class="dark">` and `src/index.css` declares
the dark palette directly on `:root` with `color-scheme: dark`. Do not reintroduce a light
theme toggle or `ThemeProvider`. Other preferences keep their own key and their own owner,
as `wallet-chain` does in `wallet-profiles`.

The palette is the dark zinc OKLCH token set referenced as `b3ZgkpUXvk`. Neutral zinc
surfaces (`--background`, `--card`, `--popover`, `--secondary`, `--muted`, `--accent`,
`--sidebar`) carry the slight 285–286 hue; `--border` and `--input` are 15% white; `--ring`
is `oklch(0.552 0.016 285.938)`; `--radius` is `0.625rem`, with the `sm`/`md`/`lg`/`xl`
steps derived from it. Do not swap these for a neutral-grey scale or a light surface.

`--chart-1` through `--chart-5` are the cyan/teal ramp: oklch hue 207–224, lightness 0.865,
0.715, 0.609, 0.52 and 0.45. `dither-kit` charts take `color="cyan"` for that series and
`grey` is the no-data seed. Do not hand a one-off hex or the old neutral grey ramp to a
chart.

Headings use Geist Variable: `--font-heading: 'Geist Variable', 'Inter Variable',
sans-serif`, imported in `src/main.tsx` from `@fontsource-variable/geist`. Use `font-heading`
for page titles, card titles and the editorial hero; body copy stays `--font-sans` (Inter
Variable).

## Frontend Interface Design Spec

- **Layout and information:** no boxes inside boxes, no nested cards, no extra dividers;
  no taglines, subtitles, secondary labels, or explanatory text; separate levels of content
  with alignment and spacing.
- **Visuals, color, and whitespace:** no gradients, saturated colors, neon colors, or
  complex shadows; headings bolder and higher-contrast than lighter/paler body text; generous
  1.5× whitespace.
- **Type, grid, and icons:** headings 18px bold (600/700), body 14px or 16px regular (400)
  or medium (500); every spacing value a whole multiple of 4px; corner radius 8px–40px by
  component size and level; icons from `reicon-react` (`ReiconFrame`: 18px glyph, 1.5px
  stroke width inside a transparent 24px × 24px frame).
- **Interaction and desktop menus:** hide secondary action buttons by default and reveal
  them by intent (`IntentSurface` / `IntentActions`); desktop multi-level menus
  (`DesktopSubmenu`) use open delay, close delay, and a safe triangle from pointer to
  submenu corners.
- **Motion:** use `--ease-out`, `--ease-in-out`, and `--ease-drawer` tokens in
  `src/index.css`; compositor-safe `transform`/`opacity`/`clip-path` only; ship
  `prefers-reduced-motion` and `@media (hover: hover) and (pointer: fine)` with every
  interaction.
- **Render acceptance:** verify alignment, line wrapping, whitespace, and overlap in the
  real rendered browser page.

## Verification

`AGENTS.md` owns the verification ladder. Run it in order and stop at the first rung that
settles the change. This file adds no rungs of its own, which is what stopped the two lists
drifting apart.

## E2E assertions

- One test asserts one thing. The runner reports the API name (`expect.toBeEnabled`) and
  the `test(` line, not the call site, and it drops the message on a locator assertion
  while keeping it on a scalar one. Two locator assertions in one test therefore fail
  identically, and reading which one broke costs a run per guess. Split them.
- A precondition wait is setup. Put it in a helper such as `waitForEligible`, so the test
  body itself asserts the subject once.
- A block that shows several values of one object is one thing. Assert the rows as one
  array, not one locator assertion per row. The failure message then names the row.
- Do not chain `.locator()` on an e2e `Locator`. The runtime does not expose it even when
  the type says it does. Build child locators from `browser.locator(...)`.

## E2E live data and mocks

- Live E2E tests MUST take external identity from environment variables or
  explicit test options: collection URL/slug, wallet key/address/label,
  expected status, chain, RPC and API endpoints. Never hardcode a specific
  drop, wallet, address, or expected status in a live test. Skip clearly when
  the required env is absent. A live check that cannot be parameterized is a
  one-off script, not suite material.
- Reusable mock helpers and fixtures MUST accept the collection, slug, stage,
  address, and response values as options. A helper must not embed one fixture
  case. A deterministic test may pass specific values into those helpers; the
  specificity belongs to the test or its fixture builder, not the shared
  helper.
- Put local env values in the ignored `.env.e2e.local`. Never commit secret
  values; document only the variable names.
