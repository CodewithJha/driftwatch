# Driftwatch: UI Specification

Status: draft v1 · Companion to [PRD.md](./PRD.md), [ARCHITECTURE.md](./ARCHITECTURE.md), [DATA_MODEL.md](./DATA_MODEL.md), [BACKEND.md](./BACKEND.md), [API.md](./API.md), [FLOWS.md](./FLOWS.md) and [SECURITY.md](./SECURITY.md). Table, function, field and error-code names are copied from those files. Where this file needs something they do not define, it is listed in section 20 ("Additions and open points") so nothing is silently different.

Legend (same as the other docs): **[V]** verified against official docs on 2026-12-15. **[U]** unverified, re-check before relying on it. **[D]** a design decision or option made in this file, not a platform fact. Visual styling (section 2) is final: the "Drum recorder" direction, chosen 2026-12-15 from the research in [UI_RESEARCH.md](./UI_RESEARCH.md). Everything else (structure, states, behaviour) is fixed by this file.

Scope: browser UI only (Vite + React + TypeScript, `src/`). No new backend function is required. The UI calls the public functions listed in API.md section 3 and nothing else.

Polish pass (2026-12-15): the hero is now a two-part composition (oversized display type, a rotated paper slip with a sample diff hunk, a larger drawn-in trace and a double-ruled drift stamp, all flat fills); the content column is 1280 px wide; timeline filters are one compact inline strip with ink-tab labels and custom selects; change detail uses the wider column and migration guide links are block-level with wrapping URLs. Reduced motion still shows the finished state.

Timeline and landing status (2026-12-15): the landing masthead and the feed timeline (sections 2.8, 5) are built on the existing queries. Not built yet: the inline diff preview in rows (O-UI-2, `changes.list` has no `diffPreview`), the stack-aware disabled state of "Only my stack" (no `stacks` API), the Load demo workspace action (no `seed` API), acknowledge from the list, and the Reconnecting banner.

Implementation status (2026-12-15): `src/` is a bare functional placeholder. It wires the routes of section 3.1 to the real Convex functions with plain unstyled markup, so the backend can be exercised end to end. While it is a placeholder it deviates from this spec as follows: section 2 (visual design) is not applied yet; `/sites/new` renders the Sites screen with the add form always visible; there is no `/sites/:siteId/select` route (page selection lives on the site detail screen); there is no `/stack` route (the `stacks` API does not exist yet); routes are not code-split; and `components/Diff.tsx` renders `diffJson` as formatted JSON next to the raw text until the `diff.json` shape is verified (API 8, check 1).

---

## 1. Principles

1. **A timeline of real diffs.** The product is "git log for the web". The home screen is a log, each entry is a diff. Anything that is not a diff, a classification of a diff, or an action on a diff is secondary.
2. **Evidence first.** Raw added and removed lines are always reachable in one click and never hidden behind a model summary. A model-written field is always shown next to the quote that backs it (FR-EXTRACT-5).
3. **Never claim "safe".** Severity is a heuristic (PRD non-goals). No green "all clear" badge exists. A quiet site reads "No changes detected since <date>", never "Safe".
4. **Honest about cost.** Credits are visible (header chip, site rows, budget panel). Any button that spends credits says so before it is pressed.
5. **Every route has loading, empty, error and partial states** (FR-FEED-4). Section 14 is the matrix.
6. **Untrusted text is text.** Scraped content (diff lines, titles, summaries, quotes, migration titles) is rendered through React's default escaping only. `dangerouslySetInnerHTML` does not appear in `src/` (SECURITY 5.4, CI grep gate **[P]**). External links: `http(s)` only, `target="_blank"`, `rel="noopener noreferrer nofollow"`.
7. **No account, no tracking.** Identity is the anonymous `ownerKey` in `localStorage` (FR-AUTH-1). No analytics scripts, no third-party fonts or widgets (SECURITY 9), so fonts are self-hosted or system fonts.
8. **Reactive by default.** Lists are Convex subscriptions. There is no manual "refresh" button anywhere, and no polling except connection status (section 10.5).

---

## 2. Visual direction (final: "Drum recorder")

### 2.0 Concept statement: "Drum recorder"

Driftwatch is drawn as a **seismograph for documentation, kept in a printed ledger**. The git-log rail (2.2) doubles as the trace of a field seismograph drum: a flat ink line that runs quiet while docs are stable and spikes when a breaking change lands. Severity is magnitude, drawn by shape (2.3) so the trace reads in grayscale. The surface is ruled ledger paper, the accent is a red pencil, and every decorative element either is data (the trace, the rail, the tick marks) or is paper (the rules, the stamp chips). Nothing glows, nothing floats, nothing is a gradient. The first second of the landing screen shows the trace mid-draw over the paper, flowing directly into the live timeline — no hero illustration, no orb, no sparkle.

Chosen on 2026-12-15 from the alternatives researched in [UI_RESEARCH.md](./UI_RESEARCH.md) (seismograph, drifting tide lines, animated diff streams, 8-bit/ledger mix). The rejected candidates and every licence checked are listed there. WebGL "planes" backgrounds were investigated (curtains.js, OGL, Unicorn Studio, Paper shaders) and rejected on perf budget and concept fit; the whole background is one SVG tile plus one SVG path.
### 2.1 Hard constraints (not options)

| Constraint | Meaning |
|---|---|
| Original, non-generic look | No stock dashboard template, no default component-library theme left unmodified, no illustration pack. |
| No gradients | Flat fills only. No gradient text, no gradient borders, no gradient meshes, no gradient buttons. |
| No purple glow | No purple-to-blue accents, no soft outer glows or colored drop shadows. Shadows, if any, are 1px hard offsets in a neutral ink color. |
| No chat bubbles | Nothing is shown as a message bubble. Summaries are plain paragraphs. Alerts are rows. There is no "assistant" voice, avatar or typing indicator anywhere. |
| Monospace accents | Monospace is used for data that is code-like: URLs, paths, API names, versions, short ids, diff lines, timestamps in the rail. Body copy is not monospace. |
| Severity not by colour alone | Every severity and kind has a text label and a distinct shape or marker (FR-FEED-5, section 17). |
| Text contrast at least 4.5:1, non-text UI boundaries at least 3:1 | Checked for the sample palettes below in section 2.4. |

### 2.2 The core visual idea: the log

Every list of changes is drawn like `git log --graph` output turned into a page:

```
 ●  7c91ae2   Scheduled function argument limit lowered          HIGH  deprecation
 │  Convex · docs.convex.dev/production/state/limits            Dec 16 09:03 UTC
 │  - | Scheduled function argument size | 8 MiB |
 │  + | Scheduled function argument size | 4 MiB |
 │
 ○  b30d1f9   Content changed on /auth/jwt                       LOW   other   (reading diff...)
 │
 ─── Dec 15, 2026 ────────────────────────────────────────────
```

- A vertical **rail** on the left with one **node** per change. Node shape encodes severity (section 2.3), so the rail is readable in grayscale.
- A **short id** next to each node: the last 7 characters of `changes._id`, lowercase **[D]**. It is cosmetic (a handle to cite in conversation, shown in monospace and copyable). It is not a content hash. The real `dedupeKey` is not sent to the client (`ChangeDetail` omits it).
- **Day separators** ("Dec 16, 2026") break the rail like `git log` date groups. Dates use the user's local time zone, with the UTC time in the `title` attribute.
- The **first two changed lines** (`diffPreview`) are shown inline under the title, in monospace, with add and delete markers. A reader sees a real diff without opening anything. `diffPreview` is the first 600 characters of `diffText` (DATA_MODEL 4.5), so the card shows at most 4 lines of it and clips with an ellipsis.

### 2.3 Severity and kind encoding

| Severity | Node shape | Text label | Marker in dense lists |
|---|---|---|---|
| `high` | solid filled circle with a heavy ring | `HIGH` | `!!` |
| `medium` | solid filled circle | `MED` | `!` |
| `low` | hollow circle | `LOW` | `·` |
| provisional (`extractionStatus: "pending"`) | dashed ring around the node | label gets a trailing `?`, for example `HIGH?` | same, with `?` |

| `kind` (`ChangeKind`) | Label shown | Glyph (ASCII, in monospace) |
|---|---|---|
| `breaking` | `breaking` | `[!]` |
| `deprecation` | `deprecation` | `[~]` |
| `removed` | `removed` | `[x]` |
| `behavior_change` | `behavior` | `[*]` |
| `new_api` | `new api` | `[+]` |
| `docs_only` | `docs only` | `[=]` |
| `other` | `other` | `[?]` |

Kind chips are outlined rectangles with square corners (no pills). Severity is the only element allowed a solid fill.

### 2.4 Palette (final)

Contrast ratios below were computed from the hex values with the WCAG 2.x relative luminance formula on 2026-12-15 (they are calculations, not browser measurements).

**Light: "Ledger paper" (default).** Warm off-white paper, near-black ink, a red-pencil accent that carries the seismograph trace and the `high` severity. The unexpected move is that the loudest colour is reserved for evidence (the trace, HIGH), never for decoration.

| Token | Hex | Use | Contrast on `--paper` |
|---|---|---|---|
| `--paper` | `#F6F3EC` | page background | n/a |
| `--ink` | `#1B1B18` | body text, trace line | 15.58 |
| `--ink-muted` | `#5B5A52` | secondary text, timestamps | 6.26 |
| `--rule` | `#8C877A` | rail, borders (non-text) | 3.23 (non-text, needs 3.0) |
| `--rule-soft` | `#D8D3C4` | ledger ruling, row separators (decorative only) | not relied on |
| `--add-bg` / `--add-ink` | `#DDF0DC` / `#14401A` | added diff lines | 9.88 on its own bg |
| `--del-bg` / `--del-ink` | `#F6DADA` / `#6B1414` | removed diff lines | 9.20 on its own bg |
| `--sev-high` | `#B3261E` | high node, label, trace spike | 5.90 |
| `--sev-med` | `#8A5A00` | medium node, label | 5.35 |
| `--sev-low` | `#3D5A80` | low node, label | 6.37 |
| `--link` / `--focus` | `#1D4F91` | links, focus ring | 7.35 |

**Dark: "Night drum" (via `prefers-color-scheme: dark`).** Same hues lightened to keep their contrast.

| Token | Hex | Contrast on `#141413` |
|---|---|---|
| `--bg` | `#141413` | n/a |
| `--ink` | `#E8E6DF` | 14.76 |
| `--ink-muted` | `#A19F95` | 6.94 |
| `--add` text on `#12301A` | `#A8E0A4` | 9.47 |
| `--del` text on `#3A1515` | `#F2B8B5` | 9.48 |
| `--sev-high` | `#FF8A80` | 8.07 |
| `--sev-med` | `#E3B04B` | 9.29 |
| `--sev-low` | `#8FB4E3` | 8.61 |

AA pairs relied on (light theme, all ≥ 4.5:1): `--ink` on `--paper` (15.58), `--ink-muted` on `--paper` (6.26), each severity on `--paper` (5.90 / 5.35 / 6.37), `--link` on `--paper` (7.35), `--add-ink` on `--add-bg` (9.88), `--del-ink` on `--del-bg` (9.20), and white (`#FFFFFF`) text on `--sev-high` (5.26, used only for filled chips). Non-text boundaries use `--rule` (3.23:1 ≥ 3:1).

Ship light with dark available through `prefers-color-scheme` (no manual toggle in MVP; add a toggle only if time remains). Do not mix palettes. Not allowed: purple or violet hues as an accent, any `linear-gradient` or `radial-gradient` (hard-stop hairline patterns are drawn as SVG tiles instead, see 2.7), any `box-shadow` with blur greater than 0 and a non-neutral color, any `filter: blur`/`drop-shadow` glow.

### 2.5 Typography (final)

All three faces are OFL-1.1, self-hosted through Fontsource npm packages (pinned versions, Latin subset, woff2), so nothing loads from a third-party origin (SECURITY 9). Availability and licences confirmed on Fontsource 2026-12-15; see [UI_RESEARCH.md](./UI_RESEARCH.md).

| Role | Face | Package | Why |
|---|---|---|---|
| Display (wordmark, hero, screen titles) | **Fraunces** (variable, opsz + WONK axes) | `@fontsource-variable/fraunces` | A characterful old-style serif with a "wonky" axis; at large sizes it reads as letterpress on the ledger, not as a dashboard. Used at 28 px and up only. |
| Body (copy, UI labels) | **Space Grotesk** (variable) | `@fontsource-variable/space-grotesk` | A techy grotesque with enough quirks (flat-sided rounds, open apertures) to sit between the ledger serif and the mono without being a default sans. |
| Mono (URLs, ids, timestamps, chips, diff lines) | **Commit Mono** | `@fontsource/commit-mono` | A neutral coding mono whose name is the product pitch ("git log for the web"). Used for everything code-like (2.1). |

Sizes: base 16 px, mono 14 px in diffs and 13 px in chips (never below 12 px), line height 1.5 body and 1.45 diff. `font-display: swap`; fallback stacks are plain system generics (`serif` / `sans-serif` / `monospace`) so text renders before files arrive. Fraunces' WONK axis appears only on the hero masthead, nowhere else.

### 2.6 Shape, spacing, motion

- Spacing scale (px): 4, 8, 12, 16, 24, 32, 48. Content column max width 880 px on the timeline, 1120 px on settings pages that have two columns.
- Corners: 0 or 2 px. Borders: 1 px solid `--rule`. No cards-on-cards.
- Motion rules (final; durations, easings, what animates):
  - Standard ease `cubic-bezier(0.2, 0, 0, 1)` for entrances, `cubic-bezier(0.4, 0, 0.2, 1)` for state changes; no springs, no bounce, nothing loops.
  - New timeline rows: slide in 8 px + fade, 150 ms. Diff unified/side-by-side toggle: 120 ms opacity crossfade. Expand/collapse (diff hunks, item cards): 180 ms height/opacity. Hover/focus states: 100 ms colour change only (no movement).
  - The drum trace (2.7) draws once at 600 ms with the standard ease, then is still. A new `high` change arriving while the timeline is open may redraw the spike once; nothing else touches the trace.
  - `prefers-reduced-motion: reduce`: all transforms and dash animations removed; new rows keep only a 1 s static background highlight fade; the trace renders fully drawn. Every animated component ships this variant (rule adopted from Smooth UI, see UI_RESEARCH.md). No skeleton shimmer: skeletons are static `--rule-soft` blocks.
- Icons: a small set of 16 px stroke icons drawn by hand or taken from an MIT-licensed set **[U]** licence check. Icons never carry meaning alone, they sit next to a text label.
- Logo: wordmark "driftwatch" set in Fraunces (the display face), with the `~` glyph in Commit Mono used as the mark (a deliberate nod to drift). Final logo is out of scope.

### 2.7 Background design (final)

Two layers, both static DOM, both cheap:

1. **Ledger ruling.** A hand-drawn 24 px SVG tile (hairline horizontal rules in `--rule-soft`, plus one heavier vertical margin rule at the rail offset) applied as a repeating `background-image` data URI on the page. Flat fills only — the "no gradients" constraint is honoured by using an SVG pattern instead of hard-stop CSS gradients. Technique reference: Hero Patterns (CC BY 4.0, see UI_RESEARCH.md); the tile itself is drawn by us, so no attribution is required.
2. **The drum trace.** One inline SVG `path` (the seismograph line) spans the masthead band on `/` and reappears as a quiet motif in page footers and empty states. It is drawn once on load (`stroke-dashoffset` animation, 600 ms) and afterwards sits still; the spike amplitudes encode severity, so the decoration doubles as a legend. On `prefers-reduced-motion` the trace renders fully drawn with no animation, and the ledger ruling is unchanged (it is static).

Perf budget: no WebGL, no canvas, no `requestAnimationFrame` loops anywhere in the background. Total added weight target ≤ 8 KB gzipped (one tile + one path, both inline). Animations are `transform`/`opacity`/dash-offset only, so they stay on the compositor at 60 fps. WebGL "planes" were investigated and rejected; the fallback library if a future version wants a live drum is OGL (Unlicense) — see UI_RESEARCH.md.

### 2.8 Screen-by-screen visual notes (how the concept lands per screen)

Structure and behaviour stay fixed by sections 5-16; these notes only pin the look.

- **Landing / hero flowing into the timeline (`/`, first visit and quiet states).** No separate marketing page: the masthead band sits directly above the feed. Left: the wordmark in Fraunces with the `~` mark; right of it, the drum trace draws once across the band, its spikes mirroring the severity shapes used in the rail below. The band ends in a heavier rule that becomes the rail itself, so the hero visibly *turns into* the timeline. The first-run state (12) places "Load demo workspace" and the `UrlForm` on the paper under the trace.
- **Feed timeline (`/`).** The ledger ruling aligns with the rail; day separators are overprinted rules in `--rule` with the date in Commit Mono, like entries in a logbook. New rows animate per 2.6. `HIGH` rows get their spike drawn into the rail margin, not a coloured card.
- **Add site with page picker (`/sites/new`, `/sites/:siteId/select`).** The flow steps are presented as ledger entries numbered in Fraunces (`1.` source, `2.` discovery, `3.` pages, `4.` baseline). `PagePicker` rows are ruled lines with square checkboxes; the selected-count footer (6.4) is a stamp chip (square, outlined, Commit Mono).
- **Site detail (`/sites/:siteId`).** Header block is a ledger heading: site name in Fraunces, `SiteStatusChip` as a stamp, the page list as ruled rows. Credit figures stay in Commit Mono, right-aligned like an account column.
- **Change detail (`/c/:changeId`).** The unified / side-by-side diff toggle (9.3) is a segmented control of two square buttons; the diff itself is the star — `--add-*` / `--del-*` fills, Commit Mono, no chrome. `ExtractedItems` (9.4) are ledger entries with the evidence quote indented under a thin rule, the model-written fields set in Space Grotesk so the two voices are visually distinct.
- **Settings / integrations (`/settings`).** Two columns from 1120 px, one below. `ChannelCard`s are flat outlined blocks with a stamp status (`connected`, `attention needed`); no cards-on-cards.
- **Budget panel (`/settings#budget`, header chip, banners).** `BudgetMeter` (13.2) is a horizontal rule that fills left to right in `--ink`, flipping to `--sev-high` only at `exceeded`; the header chip is Commit Mono `412/850`.
- **Empty, loading, error states (14).** Empty states reuse the drum trace at low amplitude with one line of Space Grotesk copy. Skeletons are static `--rule-soft` blocks (2.6). Errors get the red pencil only through text and the stamp, never a flood of `--sev-high` fills.
- **Responsive (16).** The trace and masthead collapse to a 48 px band at 390 px; the rail keeps its nodes but drops the inline `diffPreview` below 520 px; the bottom nav uses the same stamp chips as the header.

---

## 3. Information architecture

### 3.1 Routes

Routes marked "PRD" come from FR-FEED-1 to FR-FEED-3. Routes marked "new" are added here **[D]**.

| Path | Screen | Source |
|---|---|---|
| `/` | Dashboard timeline (section 5) | PRD |
| `/c/:changeId` | Change detail (section 9) | PRD |
| `/sites` | Sites list | PRD |
| `/sites/new` | Add site flow (section 6) | new |
| `/sites/:siteId` | Site detail (section 7) | new |
| `/sites/:siteId/select` | Page picker for a site in `needs_selection` (section 6.4) | new |
| `/stack` | My stack editor (section 11) | PRD |
| `/settings` | Alerts and integrations, budget and usage, demo controls (sections 10, 12, 13) | PRD |
| `/settings?channel=:channelId` | Return target of the Composio consent redirect (FLOWS 12) | PRD flow |
| `*` | Not found (section 14.6) | new |

Router: `react-router` v6 or v7 **[U]** (pick one at scaffold time, the spec uses only `<Link>`, `useParams`, `useSearchParams`, `useNavigate`). Routes are code-split by route file so the timeline loads without the diff viewer.

### 3.2 Global layout

```
┌────────────────────────────────────────────────────────────────────┐
│ ~ driftwatch   Timeline  Sites  Stack  Settings     [⌕ /]  [⚑ 3]  [● 412/850] │  header
├────────────────────────────────────────────────────────────────────┤
│ <BudgetBanner />  <DemoDataBanner />   (only when applicable)       │
├────────────────────────────────────────────────────────────────────┤
│ <main> routed screen </main>                                        │
└────────────────────────────────────────────────────────────────────┘
```

- **Header** (`AppHeader`): wordmark (link to `/`), primary nav (4 links), search trigger, unread badge, credits chip. On mobile the nav moves to a bottom bar (section 16).
- **Unread badge**: `useQuery(api.changes.unreadCount, { ownerKey })`. Shows the number, capped at `99+` (FLOWS 7.3). Clicking it goes to `/?unread=1`, which applies the "Only my stack" toggle plus severity `high`/`medium` (the same definition the count uses: relevant, not acknowledged, `high` or `medium`, latest 100 visible rows). Zero renders a plain "0" without a dot. `aria-label="3 unread relevant changes"`.
- **Credits chip**: `budget.status` shows `used / cap` as a compact numeric string and the state word when not `ok` (section 13). Clicking opens `/settings#budget`.
- **Banners** stack under the header and push content down (they are not overlays).

### 3.3 Application bootstrap (`src/main.tsx`, `src/lib/owner.ts`)

1. `./sentry` is imported first (ARCHITECTURE 2.1).
2. `getOwnerKey()` reads `localStorage["driftwatch.ownerKey"]`. If absent or not a UUID v4, it creates one with `crypto.randomUUID()` and stores it.
3. Before any other query is rendered, `OwnerGate` calls `owners.ensure({ ownerKey })` once per page load. While pending it renders the shell with `AppSkeleton` (header real, main area static blocks). On `INVALID_ARGUMENT` (corrupt key) it regenerates the key once and retries. On any other failure it renders `FullPageError` (section 14.5) with a "Try again" button.
4. Queries run without waiting for `ensure` for public data: `sites.list`, `changes.list` return `"system"` rows for unknown keys (API 3.2). So the feed renders immediately and `ensure` completes in the background. A `UNAUTHORIZED` response from any function triggers `ensure` then one automatic retry (BACKEND 3 table).
5. Storage unavailable (`localStorage` throws, private mode on some browsers): keep the key in memory for the session and show a one-line notice in Settings: "This browser blocks storage. Your stack and channels will be lost when you close the tab." No other UI change.
6. Anything that must not be shown: the `ownerKey` is never printed in the UI, put in a URL, or sent to Sentry as a tag. It is a bearer secret (SECURITY 5). The Settings page offers "Export key" only if a later version adds device transfer. Not in MVP.

### 3.4 Data hooks used by the UI

| Hook | Used for |
|---|---|
| `usePaginatedQuery(api.changes.list, args, { initialNumItems: 20 })` | Timeline. Statuses: `LoadingFirstPage`, `CanLoadMore`, `LoadingMore`, `Exhausted` [V, https://docs.convex.dev/database/pagination]. |
| `useQuery(api.changes.search, args)` | Search results (max 25). |
| `useQuery(...)` returns `undefined` while the first result loads [V, https://docs.convex.dev/client/react] | Every "loading" state below is `=== undefined`. `"skip"` is passed instead of args when a query must not run (for example search under 2 characters) and also yields `undefined`, so the UI keeps a separate boolean for "skipped" and does not show a spinner for it. |
| `useMutation`, `useAction` | Writes and the two public actions (`notifyActions.startConnect`, `notifyActions.refreshConnection`). |

Newer Convex client releases also document an options object with `throwOnError` for `useQuery` **[V, same page]**. The spec assumes the classic behaviour (errors thrown during render, caught by a boundary). Wrap every route in `Sentry.ErrorBoundary` with a `fallback` function receiving `{ error, resetError }` [V, https://docs.sentry.io/platforms/javascript/guides/react/features/error-boundary/].

Error decoding for mutations and actions, one helper `src/lib/errors.ts`:

```ts
import { ConvexError } from "convex/values";
type AppError = { code: ErrorCode; message: string; retryAfterMs?: number };   // BACKEND section 3

export function readError(e: unknown): AppError {
  if (e instanceof ConvexError && typeof e.data === "object" && e.data && "code" in e.data) {
    return e.data as AppError;                 // application error, data is what the server passed [V]
  }
  return { code: "UPSTREAM_FAILED", message: "Something went wrong. Try again in a moment." };
}
```

`ConvexError.data` carries the server payload on the client [V, https://docs.convex.dev/functions/error-handling/application-errors]. Unknown errors (network, unexpected server error) map to a generic message and are reported to Sentry by the caller (`Sentry.captureException`), tagged `op: "ui:<action>"`. Expected codes (`COOLDOWN`, `QUOTA_EXCEEDED`, `BUDGET_EXCEEDED`, `BUSY`, `INVALID_URL`, `PAGE_LIMIT`) are not sent to Sentry because they are normal outcomes.

Error code to UI mapping (extends the BACKEND section 3 table):

| Code | Surface | Copy (see section 18 for tone) |
|---|---|---|
| `UNAUTHORIZED` | silent | `ensure` then retry once. If it fails again: FullPageError. |
| `FORBIDDEN` | toast | "That item belongs to someone else, so it is read-only for you." |
| `NOT_FOUND` | inline empty state | "We can't find that. It may have been removed." |
| `INVALID_ARGUMENT` | inline on the field | the server `message`, shown verbatim (server messages are written to be user-safe) |
| `INVALID_URL` | inline on the URL field | "That doesn't look like a public web address. Use a full http or https link to a public docs site." No credits were used. |
| `PAGE_LIMIT` | inline above picker footer | "You can watch up to 12 pages per site. Unselect one to add another." |
| `QUOTA_EXCEEDED` | inline, disables the control | "Daily limit reached. Resets at 00:00 UTC (<local time>)." |
| `COOLDOWN` | button disabled with countdown | "Rescan available in 42 s" (uses `retryAfterMs`) |
| `BUDGET_EXCEEDED` | budget banner state | section 13 |
| `BUSY` | inline status | "A scan is already running for this site." |
| `DEMO_DISABLED` | hides the demo controls | no message |
| `STATE_CONFLICT` | toast, then the view refreshes by itself (reactive) | "That changed while you were looking. The page now shows the latest." |
| `UPSTREAM_FAILED` | toast | "Could not reach the service. Try again." |

---

## 4. Component inventory

All components are function components in TypeScript with `strict: true`. Props are listed with types. "Query" names the Convex function a container component calls; presentational components take props only so they can be tested without a Convex client. Files under `src/components/` unless stated. Shared types are imported from `convex/_generated` plus `convex/lib/validators.ts` (`Severity`, `ChangeKind`, `ChangeItem`, `SiteStatus`).

```ts
// src/types.ts: UI aliases of the API.md shapes (API 3.2, 3.5, 3.7, 3.8)
export type { ChangeListItem, ChangeDetail, SiteSummary, SiteDetail, PageRow, RunSummary,
              ChannelRow, BudgetStatus, BudgetState } from "../convex/lib/uiTypes";
```
**[D]** `convex/lib/uiTypes.ts` re-declares the shapes in API.md as exported TypeScript types so the client and server share one definition. If it is cheaper, infer them from function return validators with `FunctionReturnType<typeof api.changes.list>`.

### 4.1 Layout and shell

| Component | Props | Notes |
|---|---|---|
| `AppShell` | `{ children: ReactNode }` | Renders `AppHeader`, banners, `<main id="main">`, skip link, bottom nav on mobile. |
| `AppHeader` | `{}` | Reads `changes.unreadCount` and `budget.status`. Contains `NavLinks`, `SearchTrigger`, `UnreadBadge`, `CreditsChip`. |
| `NavLinks` | `{ variant: "top" \| "bottom" }` | `aria-current="page"` on the active link. |
| `SkipLink` | `{ targetId: string }` | First focusable element, visible on focus. |
| `PageHeader` | `{ title: string; subtitle?: ReactNode; actions?: ReactNode; backTo?: { to: string; label: string } }` | One `<h1>` per route. |
| `Banner` | `{ tone: "info" \| "warn" \| "error"; title: string; children?: ReactNode; action?: { label: string; onClick: () => void; busy?: boolean }; dismissKey?: string }` | `role="status"` for info and warn, `role="alert"` for error. Dismissal is remembered in `sessionStorage` under `dismissKey`. Budget banners are not dismissible. |
| `Toast` and `ToastRegion` | `{ id: string; tone: "info" \| "success" \| "error"; message: string; actionLabel?: string; onAction?: () => void }` | One `aria-live="polite"` region (errors use `assertive`). Auto-dismiss after 6 s, paused on hover and focus, never auto-dismiss when there is an action. Max 3 visible. |
| `ErrorBoundaryFallback` | `{ error: unknown; resetError: () => void }` | Used by `Sentry.ErrorBoundary`. Shows the Sentry event id when available, "Reload" and "Try again". |
| `ConfirmDialog` | `{ open: boolean; title: string; body: ReactNode; confirmLabel: string; tone?: "normal" \| "danger"; onConfirm: () => void; onCancel: () => void }` | Native `<dialog>` with `showModal()`. Focus moves to the least destructive button. |

### 4.2 Primitives

| Component | Props | Notes |
|---|---|---|
| `SeverityMark` | `{ severity: Severity; provisional?: boolean; size?: "sm" \| "md" }` | Node shape plus text label (section 2.3). `aria-label` is "High severity" (plus ", provisional" when set). |
| `KindChip` | `{ kind: ChangeKind }` | Outlined chip with glyph and label. |
| `Mono` | `{ children: ReactNode; wrap?: "none" \| "anywhere" }` | Inline monospace span, `overflow-wrap: anywhere` for URLs. |
| `RelativeTime` | `{ at: number; now?: number }` | Renders `<time dateTime={iso} title={"2026-12-16 09:03:11 UTC"}>`. Formats: under 1 min "just now", under 1 h "12 min ago", under 24 h "5 h ago", under 7 d "3 d ago", else "Dec 9". Re-evaluates every 30 s via one shared ticker (a single `setInterval` in a context, not one per row). |
| `UrlText` | `{ url: string; maxChars?: number; showHost?: boolean }` | Shows host in muted ink and path in ink. Truncates the middle with an ellipsis. Full URL in `title`. Not a link by itself. |
| `ExternalLink` | `{ href: string; children: ReactNode }` | Refuses non-`http(s)` hrefs (renders plain text). Adds `rel="noopener noreferrer nofollow"` and `target="_blank"`, and visually hidden text "(opens in a new tab)". |
| `CopyButton` | `{ text: string; label: string; copiedLabel?: string }` | Uses `navigator.clipboard.writeText`. On failure selects the text in a hidden `<textarea>` and shows "Press Ctrl+C". Announces "Copied" in the toast region. |
| `Button` | `{ variant: "primary" \| "secondary" \| "quiet" \| "danger"; busy?: boolean; disabled?: boolean; disabledReason?: string; ... }` | `busy` sets `aria-busy` and keeps the label (adds "…") without changing width. `disabledReason` becomes a visible hint below and `aria-describedby` (disabled buttons cannot show tooltips reliably). |
| `Chip` | `{ tone: "neutral" \| "info" \| "warn"; children: ReactNode }` | Used for "demo data", "muted", "paused", counts. |
| `Spinner` | `{ label: string }` | Static ring, `role="status"`, the label is visually hidden. Reduced motion: shows three static dots. |
| `Skeleton` | `{ lines?: number; height?: number }` | Static blocks. `aria-hidden`. A parent has `aria-busy="true"`. |
| `EmptyState` | `{ title: string; body?: ReactNode; actions?: ReactNode; glyph?: "log" \| "search" \| "site" \| "plug" }` | ASCII or SVG line art only (no illustrations). |
| `InlineError` | `{ id: string; children: ReactNode }` | Associated with a field through `aria-describedby`, `role="alert"` only on first appearance. |
| `Progress` | `{ value: number; max: number; label: string; tone?: "normal" \| "warn" \| "error" }` | `<progress>` element with text label, never colour only. |
| `DemoChip` | `{}` | The "demo data" chip shown on rows with `origin: "seed"` and sites with `isDemo` (FR-DEMO-1). Text "demo data", not colour only. |

### 4.3 Timeline and change components

| Component | Props | Query | Notes |
|---|---|---|---|
| `Timeline` (route `Feed.tsx`) | `{}` | `changes.list` or `changes.search` | Section 5. |
| `FilterBar` | `{ value: FeedFilters; onChange: (next: FeedFilters) => void; sites: Array<{ _id: Id<"sites">; name: string }>; disabled?: boolean }` | none | `FeedFilters = { siteId?: Id<"sites">; severity?: Severity; kind?: ChangeKind; stackOnly: boolean; text: string }`. Filters are mirrored in the URL query string (`?site=...&sev=high&stack=1&q=...`) so a view can be shared. Ids in the URL are validated, an unknown id is dropped silently. |
| `SearchBox` | `{ value: string; onChange: (v: string) => void; onSubmit?: () => void; inputRef: RefObject<HTMLInputElement>; hint?: string }` | none | Debounces 250 ms. Under 2 trimmed characters it does not call `changes.search` and the timeline is shown (FR-SEARCH-3). Hint text: "Search titles, summaries, API names and diff text. The last word matches as a prefix." (DATA_MODEL 1.2). |
| `StackToggle` | `{ checked: boolean; onChange: (v: boolean) => void; stackEmpty: boolean }` | `stacks.get` | Labelled "Only my stack". When `stackEmpty`, the toggle is disabled and a link "Set up your stack" is shown. |
| `DayGroup` | `{ date: string; children: ReactNode }` | none | Renders a `<section>` with `<h2>` "Dec 16, 2026". Groups by local calendar day. |
| `ChangeRow` | `{ change: ChangeListItem; selected?: boolean; onOpen: (id: Id<"changes">) => void; showSite?: boolean; compact?: boolean }` | none | One timeline entry. Section 5.3. |
| `DiffPreview` | `{ text: string; maxLines?: number }` | none | Renders `diffPreview` (not a full diff), first `maxLines` (default 4) with add and delete markers from the first character of each line (`+`, `-`, other = context). |
| `RelevanceBadge` | `{ relevant: boolean }` | none | Text "affects your stack". Not shown when false (absence is the default). |
| `AlertStateIcon` | `{ state: ChangeListItem["alertState"] }` | none | Text-labelled: `sent` "alert sent", `pending` "alert queued", `failed` "alert failed", `skipped` "alert skipped", `none` renders nothing. |
| `ExtractionNote` | `{ status: ChangeListItem["extractionStatus"]; severity: Severity }` | none | `pending` "Reading the diff…", `failed` "Could not classify. Showing the raw diff.", `skipped` nothing, `ok` nothing. |
| `LoadMore` | `{ status: PaginationStatus; onLoadMore: () => void }` | none | Button "Load 20 more" while `CanLoadMore`, spinner while `LoadingMore`, "You've reached the start of the log" when `Exhausted`. |

### 4.4 Diff and extraction components

| Component | Props | Notes |
|---|---|---|
| `DiffViewer` (`Diff.tsx`) | `{ diffJson?: unknown; diffText: string; truncated: boolean; expired: boolean; evidenceQuotes?: string[]; mode?: "unified" \| "split"; onModeChange?: (m: "unified" \| "split") => void; wrap?: boolean }` | Section 9.3. |
| `parseDiffJson` | `(input: unknown) => ParsedDiff \| null` (pure, `src/lib/diffModel.ts`) | Type guard for Firecrawl's `{ files: [{ chunks: [{ content, changes: [{ type, ln?, ln1?, ln2?, content }] }] }] }` shape (DATA_MODEL 4.6). Returns `null` for anything else, which triggers the `diffText` fallback. |
| `parseUnifiedDiff` | `(text: string) => ParsedDiff` (pure) | Parses `@@ -a,b +c,d @@` hunks from `diffText`. Lines not starting with `+`, `-`, space or `@@` are treated as context. Never throws. |
| `DiffHunk` | `{ hunk: Hunk; mode: "unified" \| "split"; collapsedContext: boolean; evidence: EvidenceMatch[] }` | One `@@` block. Collapses runs of more than 6 context lines into an expander row "… 14 unchanged lines" (button). |
| `DiffLine` | `{ line: DiffLineModel; evidence?: boolean }` | `DiffLineModel = { type: "add" \| "del" \| "ctx"; oldNo?: number; newNo?: number; text: string }`. Renders marker column (`+`, `−`, space), line numbers (aria-hidden, presentational), and text in a `<code>`. Marker and text are real text so screen readers get "plus" semantics through a visually hidden prefix "added:" or "removed:". |
| `ExtractedItems` | `{ items: ChangeItem[]; droppedItems: number; extractionStatus: ChangeListItem["extractionStatus"]; onJumpToEvidence: (quote: string) => void }` | Section 9.4. |
| `ItemCard` | `{ item: ChangeItem; index: number; onJumpToEvidence: (quote: string) => void }` | One extracted breaking-change item. |
| `MigrationLinks` | `{ links: Array<{ url: string; title?: string; description?: string }>; state: "searching" \| "done" \| "none" \| "skipped" }` | Section 9.5. |
| `AlertHistory` | `{ alerts: ChangeDetail["alerts"]; channelsConfigured: boolean }` | Section 9.6. |
| `ChangeActions` | `{ changeId: Id<"changes">; acknowledged: boolean; page: ChangeDetail["page"]; isOwnerOfSite: boolean }` | Acknowledge and mute buttons. |

### 4.5 Sites, discovery and scans

| Component | Props | Query | Notes |
|---|---|---|---|
| `SitesList` (route `Sites.tsx`) | `{}` | `sites.list` | Section 7.1. |
| `SiteRow` | `{ site: SiteSummary; onRescan: (id: Id<"sites">) => void }` | none | Status, pages, last scan, credits, unread. |
| `SiteStatusChip` | `{ status: SiteStatus; lastScanStatus?: "done" \| "partial" \| "failed" }` | none | Text per section 7.4. |
| `AddSiteFlow` | `{ initialUrl?: string }` | `sites.add` | Section 6. |
| `PresetGrid` | `{ presets: Preset[]; watching: Set<string>; onPick: (presetId: string) => void; busyId?: string }` | none | `Preset = { id: string; name: string; rootUrl: string }` is a UI copy of the public part of `lib/presets.ts`. **[D]** The id list is hard-coded in the client (`convex`, `workos`, `firecrawl`, `composio`, `sentry`, per US-2) and the server remains the source of truth (`NOT_FOUND` for an unknown id). |
| `UrlForm` | `{ onSubmit: (url: string) => void; busy: boolean; error?: AppError }` | none | Section 6.2. |
| `DiscoveryProgress` | `{ site: SiteDetail }` | `sites.get` | Section 6.3. |
| `PagePicker` | `{ site: SiteDetail; pages: PageRow[]; onSubmit: (sel: { pageIds: Id<"pages">[]; extraUrls: string[] }) => void; busy: boolean; error?: AppError }` | `sites.listPages` | Section 6.4. |
| `PageCandidateRow` | `{ page: PageRow; checked: boolean; disabled: boolean; onToggle: (id: Id<"pages">) => void; reasonTags: string[] }` | none | `reasonTags` are derived in the UI from the path (for example "changelog", "migration") so the user sees why it ranked, matching FR-RANK-1 signals. |
| `ManualUrlInput` | `{ host: string; value: string[]; onChange: (urls: string[]) => void; disabled: boolean }` | none | Client check: same registrable host as the site, http(s). The server is authoritative (`INVALID_URL`). |
| `SiteDetailView` (`SiteDetail.tsx`) | `{ siteId: Id<"sites"> }` | `sites.get`, `sites.listPages`, `sites.recentRuns`, `changes.list` (site filter) | Section 7. |
| `PagesTable` | `{ pages: PageRow[]; canEdit: boolean; onToggleMute: (id: Id<"pages">, muted: boolean) => void }` | none | Page status, last checked, last changed, suppressed noise count, mute. |
| `RescanButton` | `{ siteId: Id<"sites">; site: SiteSummary; selectedCount: number; budget: BudgetStatus }` | `sites.requestRescan` | Section 7.5. |
| `RunHistory` | `{ runs: RunSummary[] }` | none | Table of the last 10 runs. |
| `ScanProgress` | `{ run: NonNullable<SiteDetail["activeRun"]> }` | none | `Progress` of `appliedCount / pagesTotal` plus counts. |

### 4.6 Stack, alerts and budget

| Component | Props | Query | Notes |
|---|---|---|---|
| `StackEditor` (`Stack.tsx`) | `{}` | `stacks.get`, `sites.list` | Section 11. |
| `StackItemRow` | `{ item: StackDraftItem; siteName: string; onChange: (next: StackDraftItem) => void; onRemove: () => void; errors?: StackItemErrors }` | none | `StackDraftItem = { siteId: Id<"sites">; versionRange: string; keywords: string[] }`. |
| `KeywordInput` | `{ value: string[]; onChange: (v: string[]) => void; max: 10; error?: string }` | none | Token input: Enter or comma adds, Backspace on empty removes the last. Normalizes to lowercase, trims, 2 to 40 characters, dedupes. |
| `ChannelsPanel` (in `Settings.tsx`) | `{}` | `notify.channels` | Section 10. |
| `ChannelCard` | `{ channel: ChannelRow; onConnect: () => void; onReconnect: () => void; onToggle: (enabled: boolean) => void; busy?: "connect" \| "refresh" \| "toggle" }` | none | One card per channel. |
| `AddChannelForm` | `{ onSave: (v: { type: "github" \| "slack"; target: string }) => void; busy: boolean; error?: AppError; atLimit: boolean }` | none | Client-side regex mirrors DATA_MODEL 4.9. |
| `ConnectionStatus` | `{ connection: ChannelRow["connection"]; lastError?: string; patchedAt?: number }` | none | Text plus icon. |
| `BudgetPanel` (in `Settings.tsx`) | `{}` | `budget.status`, `sites.list` | Section 13. |
| `BudgetMeter` | `{ status: BudgetStatus }` | none | Stacked bar with ticks. Section 13.2. |
| `CreditsChip` | `{ status: BudgetStatus \| undefined }` | none | Header chip. |
| `BudgetBanner` | `{ status: BudgetStatus \| undefined }` | none | Renders nothing when `state === "ok"`. |
| `QuotaMeters` | `{}` | none | Display of per-day owner quotas: adds (5) and rescans (20). **[D]** `sites.list` does not return `owners.addsToday`, so the UI cannot show remaining quota without a new query. Until then it shows no counter and only reacts to `QUOTA_EXCEEDED`. Open point O-UI-1. |
| `DemoControls` | `{}` | `seed.loadDemo`, `seed.simulateBreakingChange` | Section 12. |

### 4.7 Hooks and utilities

| Name | Signature | Purpose |
|---|---|---|
| `useOwnerKey` | `() => string` | Context value from `OwnerGate`. |
| `useNow` | `(intervalMs?: number) => number` | Shared clock ticker (30 s default). |
| `useHotkeys` | `(map: Record<string, (e: KeyboardEvent) => void>, opts?: { enabled?: boolean; scope?: RefObject<HTMLElement> }) => void` | Section 15. Ignores events from `input`, `textarea`, `select`, `[contenteditable]` and when a modifier (Ctrl, Meta, Alt) is down. |
| `useFeedFilters` | `() => [FeedFilters, (next: Partial<FeedFilters>) => void]` | Syncs filters with `useSearchParams`. |
| `useFirstSeen` | `(ids: string[]) => Set<string>` | Tracks which timeline rows arrived after the initial render, to highlight them once (section 5.6). |
| `useCountdown` | `(untilMs: number \| undefined) => number` | Seconds left for `COOLDOWN` and the quota reset. |
| `formatCredits` | `(n: number) => string` | Integer with thin separator, no decimals. |
| `utcResetLabel` | `() => string` | "00:00 UTC (16:00 local)" for quota reset copy (FLOWS 1.2 note: the server value wins near midnight). |

---

## 5. Screen: dashboard timeline (`/`)

### 5.1 Purpose and layout

The default landing screen for returning users. It answers "what changed that I should care about?". Desktop layout:

```
┌ PageHeader: "Timeline"                                   [Add site] ┐
│ FilterBar: [Site ▾] [Severity ▾] [Kind ▾] [x] Only my stack   ⌕ search │
│ Summary strip: 3 changes today · 1 high · 2 affect your stack          │
│ ─────────────────────────────────────────────────────────────────── │
│ Dec 16, 2026                                                           │
│  ● 7c91ae2  Scheduled function argument limit lowered      HIGH [~]   │
│  │ Convex · /production/state/limits        affects your stack · alert sent │
│  │ - | Scheduled function argument size | 8 MiB |                     │
│  │ + | Scheduled function argument size | 4 MiB |                     │
│  ○ ...                                                                 │
│ Dec 15, 2026 ...                                                       │
│ [ Load 20 more ]                                                       │
└──────────────────────────────────────────────────────────────────────┘
```

"Summary strip" **[D]** is computed client-side from the loaded rows of the current day only (it is not a server aggregate): "N changes today" counts rows whose local date is today, "N high", "N affect your stack" count within those rows. It disappears when there are no rows today. It never claims totals beyond what is loaded.

### 5.2 Data and queries

```ts
const filters = useFeedFilters();
const searching = filters.text.trim().length >= 2;

const feed = usePaginatedQuery(
  api.changes.list,
  searching ? "skip" : { ownerKey, siteId: filters.siteId, severity: filters.severity, stackOnly: filters.stackOnly },
  { initialNumItems: 20 },
);
const found = useQuery(
  api.changes.search,
  searching ? { ownerKey, text: filters.text.trim(), siteId: filters.siteId, severity: filters.severity, kind: filters.kind } : "skip",
);
```

Notes:
- `changes.list` has no `kind` argument (API 3.5). The kind filter therefore applies to search only. In list mode the Kind select is disabled with the hint "Kind filtering works with search. Type at least 2 characters." **[D]** (an alternative is a client-side filter over loaded rows, rejected because a page of 20 could show 0 matches while more exist).
- **The short-page rule** (API 3.5, BACKEND 4.4): `changes.list` may return fewer than `numItems` per page when it filters by owner visibility or `stackOnly`. The UI keeps loading while `status === "CanLoadMore"` and the number of visible rows is below 10, with at most 3 automatic `loadMore(20)` calls per interaction, then shows the manual button. It never shows "No changes" while `status` is `LoadingFirstPage` or `CanLoadMore` with zero rows (instead it shows `Spinner` "Looking further back…" until `Exhausted`).
- Relevance for list rows comes from `ChangeListItem.relevant`. The `changes.relevantFor` query exists for other callers and is not needed by the timeline.
- When `searching`, results are ordered by relevance, not time. Day separators are not drawn (section 5.5).
- `status` values map: `LoadingFirstPage` is "loading", `CanLoadMore`/`LoadingMore`/`Exhausted` are "ready".

### 5.3 `ChangeRow` anatomy

| Region | Content | Source |
|---|---|---|
| Rail node | `SeverityMark` (provisional when `extractionStatus === "pending"`) | `severity`, `extractionStatus` |
| Short id | last 7 characters of `_id`, monospace, muted | `_id` |
| Title | `title` (max 160 chars, wraps up to 2 lines, then clipped) | `title` |
| Right side | `KindChip`, `SeverityMark` label | `kind`, `severity` |
| Meta line | `siteName` · `UrlText(pageUrl)` · `RelativeTime(detectedAt)` | `siteName`, `pageUrl`, `detectedAt` |
| Summary | `summary` (max 300 chars). Hidden when empty (pending extraction) and replaced by `ExtractionNote` | `summary` |
| Diff preview | `DiffPreview` of the first 4 lines. **[D]** `ChangeListItem` in API 3.5 does not include `diffPreview`. The list needs it to draw the inline diff, so add `diffPreview: string` to `ChangeListItem` (small, already on the row). Open point O-UI-2. Until added, the row omits the preview and the rail shows the summary only | `diffPreview` |
| Badges | `RelevanceBadge`, `DemoChip` (when `origin === "seed"`), unread dot (when `!acknowledged` and severity is `high` or `medium` and `relevant`), `AlertStateIcon` | `relevant`, `origin`, `acknowledged`, `alertState` |

The whole row is a single `<a>` to `/c/:id` (stretched link pattern: the title is the link, a pseudo-element covers the row) so the click target is large and screen readers hear one link. Interactive children (copy short id) sit above the overlay.

Row states:

| State | Appearance |
|---|---|
| Default | as above |
| Unread (relevant, not acknowledged, `high`/`medium`) | bold title and a 6 px square mark before the short id, plus the text "unread" visually hidden |
| Acknowledged | normal weight, no mark |
| `extractionStatus: "pending"` | provisional severity mark with `?`, `ExtractionNote` "Reading the diff…" with a spinner. Updates in place when extraction finishes (FLOWS 5.2) |
| `extractionStatus: "failed"` | `ExtractionNote` "Could not classify. Showing the raw diff." Severity from rules, label has `?` |
| `kind: "removed"` | title prefix `[x]`, title copy comes from the backend ("Page removed: /path") |
| `origin: "seed"` | `DemoChip` |
| Keyboard focus | 2 px outline in `--focus` with 2 px offset, never removed (section 17) |
| Selected (keyboard cursor `j`/`k`) | 4 px left border in ink plus background tint. Distinct from focus |

### 5.4 Filters and toggles

| Control | Behaviour |
|---|---|
| Site select | Options from `sites.list` (all visible sites, "All sites" first). Disabled while `sites` is loading. |
| Severity select | `All`, `High`, `Medium`, `Low`. Uses `by_severity_detected` on the server. |
| Kind select | Search mode only (see 5.2). |
| Only my stack | Checkbox. Server-side through `stackOnly`. Disabled with a hint when `stacks.get` is `null` or has no items. When on and the result is empty, the empty state offers "Show everything". |
| Clear filters | Appears when any filter is set. Resets the query string. |

Filter changes keep the scroll position at the top, replace the URL (not push) and do not reset the search text.

### 5.5 Search mode

- Triggered when the trimmed text is at least 2 characters (FR-SEARCH-3). Under 2 characters the timeline is shown and `SearchBox` shows its hint.
- Result rows reuse `ChangeRow` with `compact` (no diff preview) and a "Match" tag listing which field matched is NOT shown (the API does not return highlights). Results are capped at 25, so the footer says "Showing the 25 best matches. Narrow with a site or severity filter." when the result has exactly 25 rows.
- No typo tolerance: the empty state says so (section 5.7).
- Query limits are visible to the user only through errors: more than 16 terms or a term over 32 characters. The input blocks typing past 16 terms (client-side: the 17th term is not accepted) and truncates each term at 32 characters visually with a hint "Long words are cut at 32 characters." **[D]**.
- Search is reactive. A new matching change appears in the results without a reload.

### 5.6 Live updates

- Convex pushes the first page again after any insert. Rows already on screen keep their DOM identity (key = `_id`) so scroll and focus are not lost.
- A row whose `_id` was not in the first render of this view is new. `useFirstSeen` marks it so it gets the 150 ms slide-in and a 1 s tint.
- If the user has scrolled down more than one screen, new rows are not inserted above the viewport silently. A sticky pill (a text button, not a bubble) at the top reads "2 new changes" and scrolls to the top on click. **[D]** Implementation: compare the first row id of the previous render to the current list and hold new rows behind the pill while `window.scrollY > 600`.
- `aria-live="polite"` region announces "2 new changes" (not each row's content).
- A pending-extraction row updating to its real title is not announced (too chatty). Severity increasing to `high` on a row the user has focused is announced: "Severity is now high".

### 5.7 States

| State | When | Content |
|---|---|---|
| Loading (first) | `feed.status === "LoadingFirstPage"` | Header and filters render. Six static `ChangeRow` skeletons with rail nodes. `aria-busy="true"` on the list. |
| Loading (more) | `LoadingMore` | Existing rows stay, spinner with label "Loading older changes". |
| Empty: first run | no rows, `sites.list` returns no sites the owner created or any preset | `EmptyState`, title "Nothing on the log yet", body "Driftwatch watches the docs and changelogs you depend on and shows every change as a diff." Actions: **Load demo workspace** (primary, when `DEMO_ENABLED`), **Watch Convex, WorkOS, Firecrawl...** (opens preset picker), **Add a site**. FR-FEED-4. |
| Empty: sites exist but nothing yet | Sites in `baselining` or `discovering`, no changes | "Baselines are being captured. The log starts when a watched page changes." plus a list of site statuses (links to site detail). |
| Empty: watching, quiet | Sites are `watching`, no changes | "No changes detected yet. Next scan <relative time of the earliest `nextScanAt`>." Never "all clear" or "safe". |
| Empty: filtered | Filters active and zero results | "No changes match these filters." with "Clear filters". If `stackOnly` is on: "No changes affect your stack. Show everything." |
| Empty: search | Search returned `[]` | "No matches for "<text>". Search needs whole words, except the last word, which matches the start of a word. There is no typo tolerance." plus suggestions: "Try 'deprecat' to match 'deprecated' and 'deprecation'." |
| Error | The query throws (boundary catches) | `ErrorBoundaryFallback` scoped to the list, filters stay usable. "Couldn't load the log." with "Try again" (`resetError`). The error goes to Sentry with the event id shown in small print. |
| Disconnected | Convex client offline | The client reconnects by itself. Show an info `Banner` "Reconnecting…" after 3 s offline **[D]** using the connection state exposed by the client **[U]** exact hook (`useConvex().connectionState()` is documented in recent clients **[U]**). Existing rows stay. |
| Partial | Some rows have `extractionStatus` `pending` or `failed` | Rows render with the provisional marks described above. No list-level banner. |
| Budget exhausted | `budget.status.state === "exhausted"` | The log still loads (reads cost no credits). The header banner explains (section 13.4). The Add site button is disabled with a reason. |
| Seed only | Only `origin: "seed"` rows | List shows them with `DemoChip`. A one-time info `Banner` "You are looking at demo data. Add a real site to start your own log." (FLOWS 14, FR-DEMO-1). |

### 5.8 Interactions

| Action | Result |
|---|---|
| Click row or press Enter on focused row | Navigate to `/c/:id`. |
| `j` / `k` | Move the keyboard cursor down or up one row (section 15). |
| `a` on the cursor row | `changes.acknowledge`. The unread mark clears optimistically, reverted on error with a toast. |
| Click the short id | Copies `#7c91ae2 <title>` to the clipboard. Not a link. |
| Click site name | Applies the site filter (does not navigate). |
| Click severity or kind chip | Applies that filter. |
| Pull-to-refresh | Not implemented (reactive data). Browser default is left alone. |

Optimistic updates: only `acknowledge` is optimistic **[D]**. A Convex optimistic update on `changes.list` is possible with `withOptimisticUpdate` **[U]** exact API for paginated queries, so the simpler path is a local `Set` of ids acknowledged in this session that the row reads from until the server value arrives.

---

## 6. Screen: add site flow (`/sites/new`, then `/sites/:siteId/select`)

Maps to FLOWS 1 (add) and 2 (map and pick). The flow has four steps. A step indicator ("1 Source, 2 Discover, 3 Pick pages, 4 Baseline") shows progress and is a plain ordered list, not a clickable stepper (steps 2 and 4 are server work).

### 6.1 Step 1: choose a source

Two sections on one screen:

1. **Presets** (US-2): `PresetGrid` with one tile per preset. Tile shows the name and root URL. A preset that is already watched by anyone shows "Already watched" and the button reads "Open" (the server returns `existing: true`, no quota or credits charged, FLOWS 1.2). Clicking a new preset calls `sites.add({ ownerKey, presetId })` and navigates to `/sites/:siteId` on success. Presets skip discovery and selection (DATA_MODEL 4.2): the site starts in `baselining`.
2. **Any docs site**: `UrlForm` (single field, label "Docs or changelog address", placeholder `https://docs.example.com`). Submit calls `sites.add({ ownerKey, url })`.

Cost line under the form (always visible): "Adding a site costs about 1 credit to discover pages and 1 credit per watched page for the first snapshot." (FR-BUDGET-3: map 1, scrape 1 per page.) For presets: "About N credits for the first snapshot" where N is the preset's seed URL count. **[D]** The client does not know N without a new field. Until `presets` exposes a count, the preset tile says "About 1 credit per page".

### 6.2 `UrlForm` rules

| Rule | Behaviour |
|---|---|
| Normalization preview | On blur, show the normalized form below the field: lowercase host, no fragment, no tracking params, no trailing slash (FR-SITE-5). Pure client function mirroring `lib/normalizeUrl.ts` (the same module is importable on the client because it is pure TypeScript, BACKEND 2 item 3). |
| Missing scheme | `docs.example.com` is accepted and `https://` is assumed in the preview. |
| Client precheck | Reject on the client, without a network call, `file:`, `javascript:`, an IP literal, `localhost`, `*.local`, `*.internal`, embedded credentials. Message identical to the server's `INVALID_URL` copy. The server check remains authoritative (SSRF guard, NFR-9). |
| Submit | Disabled while busy. A double click is safe (the server returns `existing: true` and charges once, FLOWS 1.1). |
| Result `existing: true` | Navigate to the existing site and show a toast "You're already watching this site." |
| Errors | `INVALID_URL` inline, `QUOTA_EXCEEDED` inline with reset time and disables the form, `BUDGET_EXCEEDED` shows the budget banner and disables the form, `INVALID_ARGUMENT` inline. |

### 6.3 Step 2: discovery in progress

Route `/sites/:siteId` with site `status: "discovering"`. `DiscoveryProgress` shows:

- Title "Finding changelog and migration pages on <host>".
- A `Spinner` and an elapsed timer. Discovery normally takes a few seconds (one `map` call). After 30 s the line "Still working. Large sites take longer." appears. After 90 s it adds "If this doesn't finish, the scan will stop and you can retry." (the action has retries, FLOWS 2.2: 3 tries).
- No cancel button (no function for it in the API). Leaving the page is safe, discovery continues on the server.
- On `needs_selection` the page navigates to `/sites/:siteId/select` automatically if the user is still on it, otherwise a toast with a link.
- On `error`: `InlineError` with `site.lastError`, a "Try again" button calling `sites.requestRescan` (re-runs `discoverSite` for an `error` site with no pages, API 3.2). Cost copy: "Retrying costs another credit."

### 6.4 Step 3: the map results picker (`PagePicker`)

Shown when `status === "needs_selection"`. Data: `sites.get` for site meta and `sites.listPages` (sorted by `rankScore` desc, then `url`). The server returns the top 12 candidates (FR-RANK-1) saved with `selected: false`.

```
┌ Pick the pages to watch on docs.example.com ─────────────────────────┐
│ We found 9 likely pages. Pick up to 12.             Selected: 4 / 12 │
│ discoveryNote (if any): "The site map had no links. Showing the root page only." │
│ ──────────────────────────────────────────────────────────────────── │
│ [x] /changelog                         changelog · score 5          │
│ [x] /docs/migration/v3                 migration · score 4          │
│ [ ] /blog/2026/release-notes           blog · changelog · score 7   │
│ ...                                                                  │
│ + Add a page address manually   [ https://docs.example.com/...   ] [Add] │
│ ──────────────────────────────────────────────────────────────────── │
│ Cost: about 4 credits for the first snapshot.   [Start watching]     │
└──────────────────────────────────────────────────────────────────────┘
```

| Element | Spec |
|---|---|
| Pre-selection | Top 5 by `rankScore` with `rankScore > 0` are pre-checked **[D]** (FR-RANK shows top 12, selection is the user's call). If none has a score above 0, nothing is pre-checked and the copy says "Nothing stood out. Pick pages that list releases or migrations." |
| Row | `PageCandidateRow`: checkbox (real `<input type="checkbox">` in a `<label>` covering the row), path in mono (host muted), `title` if present, `reasonTags`, and the `rankScore` as text "score 5". Row click toggles. Link icon opens the URL in a new tab through `ExternalLink` (so the user can check a page before watching it). |
| Counter | "Selected 4 / 12" with `aria-live="polite"`. At 12, unchecked rows become disabled with the reason "Limit reached. Unselect a page first." and the `PAGE_LIMIT` copy is shown in the footer. |
| Select helpers | Buttons "Select top 5" and "Clear". No "Select all" (the limit makes it a trap). |
| Manual URLs | `ManualUrlInput`: accepts a URL on the site's host (`site.host`, registrable domain match). Counts toward the 12. Invalid input shows `INVALID_URL` copy inline before submit. Manual pages display with a "added by you" tag. After submit the server re-validates (`selectPages` `extraUrls`). |
| Preset-origin pages | Not shown here (presets skip this step). |
| Cost estimate | `selectedCount` credits (1 per page, FR-BUDGET-3). Text: "About N credits now, then about N credits per scan." The per-scan part uses `scanIntervalHours`: "Rescanned every 12 hours." When the budget `state` is `slow`: "Every 24 hours while credits are low." |
| Submit | `sites.selectPages({ ownerKey, siteId, pageIds, extraUrls })`. Disabled with reason when 0 selected ("Pick at least one page", `INVALID_ARGUMENT` otherwise). On success navigate to `/sites/:siteId` (baselining). |
| Duplicate-safe | Pressing submit twice is safe (the server derives the final selection from the arguments, FLOWS 2.2). |

Edge cases:

| Case | UI |
|---|---|
| Map returned zero links or other-host links only | Single candidate (root URL), `discoveryNote` shown in an info `Banner` above the list. The user may add pages manually. |
| Candidate list has only scores at or below 0 (kept because they are the sole candidates) | Same as the zero-score copy above. |
| More candidates than fit on a phone | The list is a single column and virtual scrolling is not used (max 12 rows). |
| User leaves and returns | Selection state is not saved locally, only the server's selection (`selected`) persists after submit. Status stays `needs_selection` (FLOWS 2.2). The checkboxes re-initialize from the pre-selection rule. |
| System (preset or demo) site | The route redirects to `/sites/:siteId` (`FORBIDDEN` on submit otherwise). |
| `STATE_CONFLICT` (site no longer `needs_selection`) | Toast and redirect to site detail. |
| Budget `exhausted` or `paused` | Submit disabled with the reason "Credits are used up for now. Picked pages are not saved." and the form remains editable. The server rejects at the baseline step and the site shows `error` or `paused_budget` (FLOWS 10.2), so the UI prevents the dead end. |

### 6.5 Step 4: baselining

After `selectPages`, the site is `baselining`. Site detail shows `ScanProgress` for the run with `trigger: "baseline"`: "Taking the first snapshot: 3 of 5 pages" using `activeRun.appliedCount / pagesTotal`. When done the status becomes `watching` and a toast reads "Watching 5 pages. The log starts when one of them changes." No change rows are created for baselines (FR-BASE-2), the UI says so on the empty log to avoid confusion.

Failure copy: a page that fails baseline shows in `PagesTable` as "Error, will retry" with `lastError` (FR-BASE-5). If every page failed, the site is `error`: "We couldn't take the first snapshot. <lastError>" with "Try again".

---

## 7. Screen: sites list and site detail

### 7.1 Sites list (`/sites`)

`SitesList` renders `SiteRow` for each `SiteSummary`, split into "Yours" and "Shared" (`ownerKey === "system"`: presets and demo, read-only). **[D]** `SiteSummary` has no explicit owner flag. Use `isDemo` or `presetId` to detect shared rows. A site with `presetId` and no creator is shared. Open point O-UI-3: add `isOwner: boolean` to `SiteSummary`.

Row columns (desktop table, mobile stacked card):

| Column | Source | Notes |
|---|---|---|
| Name and root URL | `name`, `rootUrl` | Name links to `/sites/:id`. `DemoChip` for `isDemo`. |
| Status | `SiteStatusChip` | Section 7.4. |
| Pages | `selectedCount` of `pageCount` | "5 watched of 9 found". |
| Last scan | `lastScanAt`, `lastScanStatus` | "2 h ago, done" or "partial". |
| Next scan | `nextScanAt` | Only when `status === "watching"`. "in 9 h". |
| Credits | `creditsSpent` | Integer. |
| Unread | `unreadChanges` | Count of unacknowledged relevant changes. Link to `/?site=<id>`. |
| Action | `RescanButton` | Compact. |

Sort: by `unreadChanges` desc, then `lastScanAt` desc. States: loading (3 skeleton rows), empty ("No sites yet" with Add site and the preset picker), error (boundary).

### 7.2 Site detail (`/sites/:siteId`)

```
┌ <- Sites   Convex                      [demo data]      status: watching │
│ docs.convex.dev · 12 h interval · alert on all changes: off              │
│ [Rescan (about 8 credits)]   Next scan in 9 h · last scan 2 h ago, done  │
│ ScanProgress (only while a run is active)                                │
│ ─ Tabs: Changes | Pages | Scans | Settings ────────────────────────────  │
└────────────────────────────────────────────────────────────────────────┘
```

Tabs are plain links with `?tab=` so they are shareable. Default tab "Changes".

| Tab | Content | Data |
|---|---|---|
| Changes | The timeline component filtered to this site (`changes.list` with `siteId`), same `ChangeRow`s, without the site name | `changes.list` |
| Pages | `PagesTable` (section 7.3) | `sites.listPages` |
| Scans | `RunHistory`: last 10 runs: started, trigger (`cron`, `manual`, `baseline`, `seed` shown as "scheduled", "manual", "first snapshot", "demo seed"), status, counts (`new`, `same`, `changed`, `removed`, `error`), credits (`creditsReported ?? creditsEstimated`, with "est." when only an estimate), error | `sites.recentRuns` |
| Settings | Read-only for MVP: interval, `ignorePatterns` (list of regex sources in mono), `alertAll` state, `changeTag` not shown. **[D]** The API has no function to edit `ignorePatterns`, `alertAll` or `scanIntervalHours` (only `stacks.upsert` and mute). The tab explains "These are set when the site is added." Open point O-UI-4 | `sites.get` |

### 7.3 `PagesTable`

| Column | Source | Notes |
|---|---|---|
| Page | `url` (mono), `title` | Link out through `ExternalLink`. A `canonicalUrl` redirect is not exposed in `PageRow`, so it is not shown. |
| Status | `pageStatus` | `pending` "waiting for first snapshot", `ok` "ok", `removed` "removed (not scanned)", `error` "error, will retry". Text plus icon. |
| Visibility | `visibility` | `hidden` shows "no longer linked from the site" |
| Last checked / changed | `lastCheckedAt`, `lastChangedAt` | `RelativeTime`, "never" when absent |
| Noise | `suppressedChanges` | "3 trivial edits ignored" (tooltip text also visible on focus, FR-SCAN-5) |
| Muted | `muted` | Switch "Mute" calling `sites.setPageMuted`. Disabled for shared sites (`FORBIDDEN`) with the reason "Shared sites are read-only." |
| Error | `lastError` | Shown below the row in muted text, truncated to 200 chars with "Show more" |

Only `selected` pages are listed by default. A "Show unselected candidates (N)" disclosure lists the rest as read-only.

### 7.4 `SiteStatusChip` copy

| `status` | Label | Detail line | Extra |
|---|---|---|---|
| `discovering` | "Finding pages" | "Looking for changelog and migration pages" | spinner |
| `needs_selection` | "Pick pages" | "Choose what to watch" | links to `/sites/:id/select` (own sites only) |
| `baselining` | "First snapshot" | "Taking the first snapshot (3 of 5)" | spinner |
| `watching` | "Watching" | "Next scan in 9 h" | with `lastScanStatus`: `partial` adds "last scan incomplete", `failed` adds "last scan failed" |
| `paused_budget` | "Paused: credits" | "Credits are used up. Scans resume when credits recover." | warn tone |
| `error` | "Needs attention" | `lastError` (truncated) | "Try again" |

### 7.5 Rescan (`RescanButton`)

Calls `sites.requestRescan({ ownerKey, siteId })` (FR-SCAN-8, US-12).

| Condition | Button |
|---|---|
| `watching` or `error` and no live lock and no cooldown | Enabled: "Rescan" plus cost hint "about N credits" (N = `selectedCount`). |
| Scan running (`scanLockUntil` in the future, or `activeRun.status === "running"`) | Disabled, label "Scan in progress", `Progress` shown. |
| `COOLDOWN` | Disabled, "Rescan available in 42 s" (live countdown from `retryAfterMs`, then re-enabled). |
| `QUOTA_EXCEEDED` | Disabled, "Daily rescan limit reached. Resets at 00:00 UTC". |
| `paused_budget` or budget `exhausted` or `paused` | Disabled, "Credits are used up". |
| `needs_selection`, `discovering`, `baselining` | Hidden (nothing to rescan). |
| Shared site (preset or demo) | Enabled. System rows are readable by all and rescan is allowed for them (BACKEND 3 `FORBIDDEN` row says system rows are read-only except rescan). Quota and cooldown still apply. |

After success: a `Toast` "Scan started" and `ScanProgress` appears (reactive from `sites.get.activeRun`). A manual scan of up to 10 pages normally completes within 90 seconds (NFR-4), so the progress copy is "Checking 3 of 8 pages. This usually takes about a minute." After 3 minutes: "Taking longer than usual. Results will appear in the log when ready." (polling continues on the server up to 30 minutes, API/BACKEND constants).

Result summary (when a run finishes while the user is on the page): "Scan finished: 1 changed, 7 unchanged. Used 8 credits." from `counts` and `creditsReported ?? creditsEstimated`. A `partial` run says "Scan finished with gaps: 2 pages could not be checked." with a link to the Pages tab filtered to errors.

---

## 8. Screen: shared patterns for scan results (partial states)

| Situation | Where shown | Copy |
|---|---|---|
| Run `partial` | Site header and Scans tab | "Last scan was incomplete: 6 of 8 pages checked." |
| Run `failed` | Site header | "Last scan failed. <error>" and Rescan |
| Page `error` | Pages tab | "Could not read this page, will retry on the next scan." |
| Page `removed` | Pages tab and a `removed` change in the log | "This page is gone (404 or 410)." |
| Page `hidden` | Pages tab and a low change | "This page still exists but is no longer linked from the site." |
| Extraction `pending` | change row/detail | "Reading the diff…" |
| Extraction `failed` | change row/detail | "Could not classify. The raw diff is below." |
| Alerts `failed` | change detail | "Alert not delivered after 3 tries." with Reconnect action when the channel is in `error` |
| Migration search skipped | change detail | "No migration guide search was run." (budget or search cap) |
| Diff truncated | change detail | "Long diff, cut at the last full hunk." |
| Diff expired | change detail | "Full diff expired after 120 days. Summary and extracted items are kept." |

---

## 9. Screen: change detail (`/c/:changeId`)

### 9.1 Purpose and layout

The "commit view". It shows one detected change as a diff with its classification, evidence and what happened next. Data: `changes.get({ ownerKey, changeId })` returns `ChangeDetail | null` (API 3.5).

Desktop (two columns above 1024 px; the right column becomes a block below the title on smaller widths):

```
┌ <- Timeline                                                                     ┐
│ commit 7c91ae2                                  [Acknowledge]  [Mute this page] │
│ Scheduled function argument limit lowered                                       │
│ ● HIGH  [~] deprecation   affects your stack   demo data                        │
│ Convex · docs.convex.dev/production/state/limits ↗ · detected Dec 16 09:03 UTC  │
│ Summary (plain paragraph, max 300 chars)                                        │
│ ┌ left (about 65%) ──────────────────────┐ ┌ right (about 35%) ───────────────┐│
│ │ Diff   [Unified | Split] [Wrap] [Copy] │ │ Extracted changes (2)            ││
│ │ @@ -40,3 +40,3 @@                      │ │  ItemCard...                     ││
│ │  context                               │ │ Migration guides                 ││
│ │ -| Scheduled function ... | 8 MiB |    │ │ Alerts                           ││
│ │ +| Scheduled function ... | 4 MiB |    │ │                                  ││
│ └────────────────────────────────────────┘ └──────────────────────────────────┘│
└─────────────────────────────────────────────────────────────────────────────────┘
```

On tablet and mobile the order is: title block, summary, extracted changes, diff, migration guides, alerts. Rationale: on a narrow screen the conclusion comes first and the evidence follows (section 16).

### 9.2 Header block

| Element | Source | Notes |
|---|---|---|
| Back link | router | "Timeline" or "<site name>" depending on where the user came from (`location.state.from`), default to timeline |
| Short id | last 7 chars of `change._id` | `CopyButton` copies the absolute URL of the page |
| Title | `change.title` | `<h1>`, text only |
| Marks | `SeverityMark`, `KindChip`, `RelevanceBadge`, `DemoChip` (`origin === "seed"`) | Provisional severity has `?` when `extractionStatus === "pending"` |
| Page link | `page.url`, `page.title` | `ExternalLink`, full URL visible, `UrlText` on narrow screens |
| Site link | `site.name`, `site.rootUrl` | Link to `/sites/:id` |
| Detected | `change.detectedAt` | Absolute local time plus UTC |
| Summary | `change.summary` | Hidden when empty. When extraction is pending: "Reading the diff…" |

### 9.3 Diff viewer (`DiffViewer`)

Input priority (FR-FEED-2, DATA_MODEL 4.6):

1. `diffJson` through `parseDiffJson`. Chunks and changes give exact line numbers and types.
2. If `diffJson` is absent or fails the type guard, `parseUnifiedDiff(diffText)`.
3. If both are empty or `expired`: the expired state (below).

Rendering rules:

| Rule | Detail |
|---|---|
| Line types | `add`, `del` and `normal` (context) map to `add`, `del`, `ctx`. Unknown types render as context and the unknown type is reported once to Sentry as a warning (`captureMessage`, deduped per session) because Firecrawl owns the shape **[U]** (the shape was verified in docs on 2026-12-15 but the type set may grow). |
| Line numbers | Shown in two gutters in split mode (old, new) and one narrow pair in unified mode, using `ln1`/`ln2` for context and `ln` for adds and deletes when present. Absent numbers render blank. Gutters are `aria-hidden`. |
| Marker column | `+` for add, `−` (minus sign, U+2212 for visual width) for delete, blank for context. A visually hidden word "added" or "removed" precedes the text for screen readers. |
| Colours | Add and delete backgrounds from section 2.4 tokens, plus the marker, so the meaning survives grayscale and colour blindness (FR-FEED-5). |
| Long lines | Default no wrap with horizontal scroll inside the diff container (`overflow-x: auto`, `tabindex="0"`, `role="region"`, `aria-label="Diff for <path>"`). Toggle "Wrap lines" switches to `white-space: pre-wrap; overflow-wrap: anywhere`. Persisted in `localStorage` key `driftwatch.diff.wrap`. |
| Modes | Unified (default on mobile and tablet) and split (default on desktop at 1100 px and above). Split pairs consecutive del and add lines as left and right, unmatched lines leave a blank cell. Persisted in `localStorage` key `driftwatch.diff.mode`. The toggle is a two-option radio group, not tabs. |
| Context | Hunks keep Firecrawl's context lines. Runs longer than 6 context lines collapse into an expander. Expand state is not persisted. |
| Hunk headers | `@@ -40,3 +40,3 @@` lines render as dim monospace rows. Each hunk has an id `hunk-<n>`. |
| Intra-line highlight | **[D]** optional, only if time remains: for a del line directly followed by an add line of similar length, highlight changed characters with underline plus background (not colour alone). A simple common prefix and suffix trim is enough, no diff library. |
| Size | A hunk list over 400 lines renders the first 200 lines and a "Show N more lines" button, to keep long diffs responsive. The cap on stored diff text is 20,000 characters, so this is a rendering cap, not a data one. |
| Text safety | Every line is a React text child inside `<code>`. Control characters are stripped on write (NFR-10), the client additionally replaces any remaining `\u0000`-`\u0008`, `\u000B`, `\u000C`, `\u000E`-`\u001F` with the visible symbol `␦` **[D]** and renders bidirectional override characters (U+202A to U+202E, U+2066 to U+2069) as visible escapes (`<U+202E>`) so a hostile page cannot visually reorder a diff line. |
| Copy | "Copy diff" copies `diffText` (not the parsed model) with the page URL as a first line comment `# <url>`. When only `diffJson` is available it serializes the parsed model back to unified format. |
| Header strip | Above the diff: `+N −M lines` totals computed from the parsed model, hunk count, and file path when `files[].to` or `from` is present (the sample shows `null`, so it is hidden when absent). |

Evidence highlighting: `evidenceQuotes` (from `items[].evidenceQuote`) are matched against diff line text after whitespace normalization (collapse runs of whitespace, trim), mirroring the server check (BACKEND 6/7.2: substring of normalized diff plus excerpt). A matching line gets an "evidence" marker (`◆` plus visually hidden "evidence for item 1") and the item's card can jump to it (`onJumpToEvidence` scrolls and moves focus to the line, which has `tabindex="-1"`). If the quote is not in the diff (it came from the snapshot `excerpt`) the item card says "Quote is from the page excerpt, not in this diff." and does not offer a jump.

Diff states:

| State | UI |
|---|---|
| Loading | `changes.get` is `undefined`: title and diff skeleton (static lines of random but deterministic widths). |
| Not found | `null`: EmptyState "We can't find that change. It may belong to another browser's private site." (visibility rule: `ownerKey === "system" \|\| === caller`). Link back to timeline. |
| Ready | as above |
| Empty diff (`diffText === ""` and no `diffJson`) and not expired | Kinds `removed` and `hidden`-derived `other` have no diff by design (FLOWS 5, DATA_MODEL 4.5). Show "No text diff for this change. The page was removed." or "...is no longer linked from the site." based on `kind` and summary. |
| Truncated (`diffTruncated`) | Info line above the diff: "Long diff, cut at the last full hunk. Open the page for the rest." with the page link. |
| Expired (`diffExpired`) | Replace the diff with "Full diff expired after 120 days. Summary and extracted items are kept." The `diffPreview` is shown (first 600 characters) in the viewer's style so some evidence stays. |
| JSON shape invalid | Silent fallback to `diffText`. One Sentry warning per session. |
| Parse error in `parseUnifiedDiff` | Never throws. Worst case the whole text renders as one context block. |
| Very large `diffJson` (up to 150,000 bytes) | Parsed once in `useMemo` keyed by `change._id`. |

### 9.4 Extracted breaking changes (`ExtractedItems`, `ItemCard`)

Source: `change.items: ChangeItem[]` (max 20), `change.droppedItems`, `change.extractionStatus`.

`ItemCard` layout (a bordered block, not a bubble; the left edge carries the severity node):

```
● HIGH  [~] deprecation                                         item 1 of 2
Scheduled argument size lowered
API        ctx.scheduler.runAfter           (mono)
Version    8 MiB  →  4 MiB                  (versionFrom → versionTo)
Removal    2027-03-01                       (removalDate, shown as written)
Evidence   “Scheduled function argument size | 4 MiB”   [Show in diff]
Suggested fix
  Pass ids and read data inside the function.
```

| Field | Rule |
|---|---|
| Order | Highest severity first, then as stored (the server already sorts, BACKEND 7.2). |
| Title | `item.title` (max 160 chars). |
| `affectedApi` | Monospace, `CopyButton` on hover and focus. Hidden when absent. |
| `versionFrom` / `versionTo` | "8 MiB → 4 MiB". If only one exists: "from 8 MiB" or "to 4 MiB". Values are strings as written by the model and shown as text. They are not parsed or compared. |
| `removalDate` | Shown exactly as stated on the page (DATA_MODEL 3: not parsed). Label "Removal date (as written)". When it looks like an ISO date (`^\d{4}-\d{2}-\d{2}$`), also show "in 76 days" or "N days ago" computed client-side, labelled "approx.". |
| `evidenceQuote` | In a `<blockquote>` with a left rule, text only. Always shown, never collapsed (principle 2). |
| `suggestedFix` | Plain text paragraph under a "Suggested fix" label with the note "Model-written. Check it against the page." in small muted text (principle 3). Hidden when absent. No "Apply" button (no auto-fix, PRD non-goals). |
| Kind and severity | `KindChip`, `SeverityMark` (not provisional, since items exist only after extraction). |

Section states:

| State | UI |
|---|---|
| `extractionStatus: "pending"` | A single block: "Reading the diff to find breaking changes…" with `Spinner`. After 5 minutes since `detectedAt` it adds "Taking longer than usual. A background check retries automatically." (sweeper: `extractionClaimedAt` TTL 5 min, stalled after 30 min, FLOWS 13). |
| `ok` with items | Cards. |
| `ok` with 0 items | Should not occur (items empty implies fallback to `failed`). If it does: "No specific breaking items were found. Read the diff." |
| `failed` | "Could not classify this change automatically. The severity shown comes from simple keyword rules. Read the diff below." Severity label includes "keyword rules". |
| `skipped` | Used for `removed` and `hidden` changes: "No analysis needed. <reason from summary>". |
| `droppedItems > 0` | Footnote under the cards: "2 model claims were dropped because their quotes were not found on the page." This is a trust feature (FR-EXTRACT-5) and is always shown when the count is above zero. |
| Budget skipped extraction | If `extractionStatus === "pending"` and `budget.status.state` is `exhausted` or `paused`: "Analysis is waiting for credits. The raw diff and keyword severity are shown." |
| More than 5 items | First 5 shown, "Show N more" button. |

### 9.5 Migration links (`MigrationLinks`)

Source: `change.migrationLinks` (max 3, each `{ url, title?, description? }`), FR-MIGRATE.

| State | Condition | UI |
|---|---|---|
| Hidden | Change has no `deprecation` or `breaking` item and `kind !== "removed"` | Section not rendered. |
| Searching | Extraction `ok`, an eligible item exists, `migrationLinks` empty, change younger than 10 minutes, and `budget.status.searchesToday < searchCap` | "Looking for a migration guide…" with spinner. |
| Done | links present | List: title as `ExternalLink` (falls back to the host plus path when `title` is absent), description under it (max 200 chars, text), host in muted mono. Heading "Possible migration guides". Footnote "Found by search, not verified. Check that it matches your version." |
| None | Searched, no links | "No migration guide found." |
| Skipped | Older than 10 minutes with no links and `searchesToday >= searchCap`, or budget `exhausted` | "Migration search was skipped (daily search limit or credits)." |

**[D]** The UI cannot tell "searched, found nothing" from "not searched" because the change row has no search flag. The 10-minute heuristic above is a UI-side approximation. Open point O-UI-5: add `migrationSearch: "none" \| "done" \| "skipped"` to `changes` or derive it from the ledger.

### 9.6 Alert history (`AlertHistory`)

Source: `change.alerts` (one per channel) and, for the "no channels" case, `notify.channels`.

| `alerts[].status` | Row |
|---|---|
| `sent` | "Sent to GitHub maya-dev/shop-api. <RelativeTime(sentAt)>" with the issue link when `externalUrl` exists ("View issue ↗"). For Slack with no `externalUrl`: "Sent to Slack #dev-alerts" without a link (FLOWS O-5, **[U]** whether a permalink is returned). |
| `pending` | "Queued for GitHub maya-dev/shop-api. Attempt 2 of 3." (from `attempts`, `MAX_ALERT_ATTEMPTS = 3`). |
| `failed` | "Not delivered to GitHub maya-dev/shop-api after 3 tries. <error>" (error is server-sanitized, max 300 chars, no tokens) and a "Reconnect" link to `/settings` when the channel is in `error`. |
| `skipped` | One line per `skipReason`: `rate_limited` "Skipped. Alerts paused today for this channel (limit 10 per day)."; `channel_disabled` "Skipped. This channel was turned off."; `not_connected` "Not sent. Connect GitHub or Slack in Settings." with link; `not_relevant` "Skipped. This change doesn't match your stack." |

Empty states:

| Case | Copy |
|---|---|
| `severity !== "high"` | "Alerts are sent only for high severity changes." |
| `origin === "seed"` | "Demo data never sends alerts." |
| No channels configured and severity `high` | "No alert channel is set up. Connect GitHub or Slack to get alerts for changes like this." link to `/settings#alerts`. No backfill note: "Channels only get alerts for changes detected after they are connected." (BACKEND 13.12, FLOWS 8.3) |
| Alerts pending dispatch | "Alerts are queued." |

### 9.7 Actions (`ChangeActions`)

| Action | Function | Behaviour |
|---|---|---|
| Acknowledge | `changes.acknowledge` | Idempotent. Button flips to a disabled "Acknowledged" with a check glyph and text. There is no un-acknowledge in MVP (DATA_MODEL 4.7). Optimistic. On success the header unread badge decreases reactively. |
| Mute this page | `sites.setPageMuted({ pageId, muted: true })` | Opens `ConfirmDialog`: "Mute /production/state/limits? Driftwatch will stop checking this page. You can unmute it from the site's Pages tab." Muted pages are skipped by scans (DATA_MODEL 4.3). After mute the button reads "Muted" with an "Undo" action in the toast. Hidden for shared sites (`site.isOwner === false`): replaced by the note "Shared sites are read-only." |
| Open page | link | `ExternalLink` to `page.url`. |
| Copy link | `CopyButton` | Copies the absolute URL of `/c/:id` (anyone with the link can open it if the change is public). A private change (`ownerKey` not `"system"`) link opens only in the owner's browser. The button label is "Copy link", with the note "Only you can open links to your own sites." shown for private changes. |
| Previous and next | keys `[` and `]` | Navigate to the neighbouring change in the list the user came from (passed in `location.state.ids`). Hidden when the state is missing (deep link). |

### 9.8 Edge cases

| Case | UI |
|---|---|
| Change deleted or unknown id | Not found state. |
| Change of a private site opened from another browser | Same as not found (visibility filter). No hint that it exists. |
| `kind: "removed"` | Title "Page removed: <path>". Extraction section "No analysis needed". Diff section "No text diff. The page was removed." Migration links section follows rules (search is attempted for removed pages, FLOWS 9). |
| `hidden` low change (`summary: "Page is no longer linked from the site"`) | As above, severity `low`. |
| Same page changed twice | Two separate changes. The detail page shows the previous and next change of the same page as "Earlier change on this page" and "Later change" links **[D]** only when cheap: a `changes.list` call with `siteId` filter is available, a per-page filter is not. So this feature is cut from MVP. |
| Very long title or URL | Wrap anywhere, no horizontal scroll on the page. |
| `items[].evidenceQuote` contains markup | Rendered as text. |
| `diffPreview` vs `diffText` disagree | `diffText` wins. `diffPreview` is used only for the expired state and list cards. |

---

## 10. Screen: alerts and integrations settings (`/settings#alerts`)

### 10.1 Layout

`/settings` has three sections in one scrolling page with a sticky in-page index on desktop: **Alerts and integrations** (this section), **Budget and usage** (section 13), **Demo** (section 12). Anchors: `#alerts`, `#budget`, `#demo`.

```
Alerts and integrations
Driftwatch files a GitHub issue or posts a Slack message for high severity changes that affect your stack.
Connected through Composio. Alerts go to your own repo or channel.

[ GitHub  maya-dev/shop-api     ● Connected   [x] Enabled     alerts today 1 / 10 ]
[ Slack   #dev-alerts           ! Reconnect needed: <lastError>   [Reconnect]       ]
[ + Add a channel ]
Note: Channels only get alerts for changes detected after they are connected.
```

### 10.2 `ChannelCard`

Data: `notify.channels` returns `ChannelRow[]` (API 3.7), never the Composio user id or tokens.

| Element | Spec |
|---|---|
| Header | Type icon plus text "GitHub" or "Slack", `target` in mono. |
| `ConnectionStatus` | See table 10.3. |
| Enabled switch | `notify.setEnabled`. Disabled unless `connection === "active"` with the reason "Connect first." `STATE_CONFLICT` shows the same reason as a toast. |
| Quota | "Alerts today: 1 of 10" (`alertsToday`, `MAX_ALERTS_PER_DAY = 10`). At 10: "Alerts paused today. More resume at 00:00 UTC." (FLOWS 8.3: UI says "Alerts paused today"). |
| Last error | `lastError` (max 300 chars, already redacted) in a muted block with a "Reconnect" button when `connection === "error"`. |
| Remove | **[D]** The API has no channel delete function. The card offers "Turn off" only. Open point O-UI-6 (`notify.removeChannel`). |
| Test | No "send test alert" in MVP (a test would spend a Composio call and an issue or message in the user's account, and no function exists). Open point O-UI-7. |

### 10.3 Connection states (FLOWS 12.2)

| `connection` | `ConnectionStatus` text | Primary button | Switch | Notes |
|---|---|---|---|---|
| `none` | "Not connected" | "Connect GitHub" or "Connect Slack" | disabled | `notifyActions.startConnect` |
| `pending` | "Waiting for you to approve access…" with spinner | "Check again" (runs `refreshConnection`) and "Start over" after 30 s (runs `startConnect` again, allowed after 30 s, else `STATE_CONFLICT`) | disabled | After 2 minutes: "Still waiting. Connection requests expire after about 10 minutes. Press Start over to get a new link." (FLOWS 12.2, **[V\*]** in FLOWS) |
| `active` | "Connected" | none | enabled | |
| `error` | "Needs reconnecting" + `lastError` | "Reconnect" | disabled | Alerts skipped with `not_connected` meanwhile |

### 10.4 Add a channel (`AddChannelForm`)

Fields: Type (radio GitHub, Slack), Target. Validation (client mirrors server, DATA_MODEL 4.9):

| Type | Target pattern | Label and help |
|---|---|---|
| GitHub | `^[A-Za-z0-9_.-]{1,39}/[A-Za-z0-9_.-]{1,100}$` | "Repository (owner/name)". Help: "You need permission to create issues there. For an organization's private repo, an admin may need to approve the app first." (FLOWS 12.3, **[V\*]** in FLOWS). |
| Slack | `^[CG][A-Z0-9]{8,}$` (id) or `^#?[a-z0-9._-]{1,80}$` (name) | "Channel name or id". Help: "Messages are posted as you. You must be a member of the channel." (FLOWS 12.3, **[V\*]** in FLOWS). **[U]** which of the two forms the send action accepts: until verified, show the id form as the recommended one and keep the name form accepted. |

Limits: at most 4 channels per owner. At the limit the form is replaced by "You've reached 4 channels. Turn one off or ask for a reset." (no delete, see 10.2). Duplicate `(type, target)` returns the existing row (server upsert), the UI scrolls to and highlights it. Submit calls `notify.saveChannel`, then the new card appears in `none` state with the Connect button focused. A `INVALID_ARGUMENT` error shows the server text inline.

### 10.5 Connect flow in the browser (FLOWS 12 diagram)

1. User presses Connect. The button goes `busy`. Call `notifyActions.startConnect({ ownerKey, channelId })`.
2. Success returns `{ redirectUrl }`. The UI validates it is `https:` and opens it in a **new tab** with `window.open(url, "_blank", "noopener")`; if the popup is blocked, it shows a visible link "Open the approval page" (`ExternalLink`). It does not navigate the current tab away, so the app state survives. **[D]** Composio's callback redirect is configured to `APP_URL/settings?channel=<id>` (FLOWS 12 diagram) so the consent tab lands back on Settings.
3. The channel enters `pending` (reactive). While any channel on the page is `pending` and the tab is visible, poll `notifyActions.refreshConnection` every 3 seconds for at most 2 minutes (the only polling in the app), then stop and show "Check again". Polling pauses when `document.visibilityState !== "visible"` and resumes with an immediate check on focus.
4. When the page loads with `?channel=<id>` (the redirect target), run `refreshConnection` once immediately and strip the parameter. Query parameters like `status=success` are ignored as hints (FLOWS 12.3). Only the server's answer changes the state.
5. `active`: toast "GitHub connected. Turn on alerts when you're ready." Focus moves to the Enabled switch.
6. Errors: `UPSTREAM_FAILED` toast "Could not start the connection. Try again in a moment." (generic by design, details go to Sentry). `STATE_CONFLICT` (pending and patched under 30 s ago) shows "A connection is already starting. Wait a few seconds." and the button is disabled with a countdown.

Reconnect from a change detail ("Reconnect" link) goes to `/settings#alerts` and scrolls to the card in `error`.

### 10.6 States

| State | UI |
|---|---|
| Loading | Two skeleton cards. |
| Empty (no channels) | `EmptyState` "No alert channels", "Connect GitHub to get an issue for each high severity change that affects your stack. Slack is optional." with Add a channel. Also "Without a channel, changes still appear in your log." (FLOWS 12.3). |
| Error loading | Boundary fallback scoped to the section. |
| Partial | Mixed connection states shown per card. |
| Stack empty | A warning `Banner` above the channels: "Your stack is empty, so no change counts as relevant and no alert will be sent." with link to `/stack`. Exception: sites with `alertAll` (set on creation). Because the UI cannot read it for every site, the warning says "unless a site is set to alert on everything" **[D]**. |

---

## 11. Screen: my stack (`/stack`)

`StackEditor` edits the single `stacks` row (FR-STACK-1, API 3.6). Purpose: tell Driftwatch which libraries and which keywords matter, so "Only my stack" and alert eligibility work.

Layout: a list of `StackItemRow`s plus "Add library". Each row: site name (select from `sites.list`, a site can appear once), `versionRange` (text, max 40 chars, display only, placeholder `^1.30`, help "Shown with alerts. Driftwatch doesn't compare versions."), and `KeywordInput` (max 10 keywords, each 2 to 40 chars, lowercase, trimmed, help "Optional. Only changes whose title, API names or diff text contain one of these words count as yours. Leave empty to include every change on this site.").

Rules (match `stacks.upsert` errors): max 15 items; no duplicate site; keywords normalized as in DATA_MODEL 4.8. The save button is "Save stack", enabled when the draft differs from the saved value (deep compare). Save calls `stacks.upsert({ ownerKey, items })` and shows a toast "Stack saved. The timeline updated." The timeline updates reactively because relevance is computed in the query (FR-STACK-2).

| State | UI |
|---|---|
| Loading | Skeleton rows. |
| Empty | "Your stack is empty. Add the libraries you depend on so Driftwatch can tell you which changes affect you." and **Add library**. If no sites exist: link to `/sites/new`. |
| Site missing from the list (stale `siteId`) | The row is dropped silently in the draft, as the server ignores stale ids (DATA_MODEL 4.8). |
| Validation error | Inline per field (`aria-describedby`), the save button explains why it is disabled. Server `INVALID_ARGUMENT` text shown at the top. |
| Unsaved changes | A "You have unsaved changes" text near the button and a `beforeunload` prompt only when the draft differs (not on every visit). |
| Keyword caveat | A note: "Keywords are matched against the title, API names and the start of the diff. A keyword that appears only deep inside a long diff can be missed." (DATA_MODEL 4.8 known limit.) |

---

## 12. Demo controls and first-run (`/settings#demo`)

Visible only when the server accepts demo calls. `DEMO_DISABLED` from any `seed.*` call hides the panel for the rest of the session (the env flag is server-side, so the UI discovers it by trying; it does not call at render time). **[D]** To avoid showing a dead panel, call `seed.loadDemo` only on click, and render the panel by default only when `import.meta.env.VITE_DEMO_UI === "true"`.

| Control | Function | Behaviour |
|---|---|---|
| Load demo workspace | `seed.loadDemo({ ownerKey })` | Idempotent. Returns `{ created, sites, changes }`. Toast "Loaded 4 demo sites and 17 demo changes." or "Demo data is already loaded." All demo rows carry `DemoChip`. Also offered on the first-run empty state (FR-FEED-4). Cost: 0 credits. |
| Add the live demo page | `sites.add({ presetId: "demo" })` | Baselines the controllable page (about 1 credit). Button disabled until the demo workspace is loaded. |
| Simulate a breaking change | `seed.simulateBreakingChange({ ownerKey, scenario })` | Scenario select: `deprecation`, `removal`, `rename`, `new_api`, `noise` with one-line explanations: deprecation "A function gets a removal date", removal "A page section disappears", rename "An option changes its name", new_api "A new option is added", noise "Only a date line changes (should be ignored)". Returns `{ version, url }`. Result copy: "The demo page is now version 4. Press Rescan on the demo site to see it as a change." with a link to the site (FLOWS 14). It does not call Firecrawl by itself. |
| Rescan demo site | `RescanButton` | Cooldown 60 s, quota applies. A full run costs about 8 credits (1 rescan, 5 extraction, 2 search; FLOWS 14). The cost hint under the button says so. |

A one-line "demo script" list below the controls guides a presenter: 1) Load demo workspace, 2) Add the live demo page, 3) Simulate a breaking change (`deprecation`), 4) Rescan, 5) Open the new change at the top of the log. This is the target of NFR-14 (first diff in under 2 minutes).

---

## 13. Screen: budget and usage panel (`/settings#budget`, plus header chip and banners)

Source: `budget.status` (query, no args) returns `BudgetStatus = { cap, reserve, used, spendable, state, softTarget: 600, overSoftTarget, searchesToday, searchCap: 6, lastRollupAt? }` (API 3.8). All Firecrawl credits are one shared pool for every visitor (PRD non-goals), so the panel is global, not per user.

### 13.1 Panel contents

| Block | Content |
|---|---|
| Meter | `BudgetMeter` (13.2). |
| Numbers | "Used 412 of 1,000" · "Reserve kept back 150" · "Spendable 438". Plain text list (`<dl>`). |
| Soft target | When `overSoftTarget`: "Past the 600 credit target for this event." (NFR-1 soft target). |
| State line | Text per state (13.3). |
| Searches today | "Migration searches today: 2 of 6". Resets at 00:00 UTC. |
| Last reconcile | "Credit count last checked <RelativeTime(lastRollupAt)>" or "not yet". Tooltip text visible on focus: "Firecrawl reports usage with a delay, so the count is corrected once a day." (FLOWS 10.3). |
| Per-site credits | Table from `sites.list` (`creditsSpent` per site), sorted desc, so users see what costs most. |
| Cadence note | "While spendable credits are under 300, scans run every 24 hours instead of 12." (FR-BUDGET-4, FLOWS 10.1). |
| Quotas | Daily owner limits shown as plain text: "5 new sites and 20 rescans per day per browser" (PRD FR-AUTH-2). Remaining counts are not available (O-UI-1). |

### 13.2 `BudgetMeter`

A horizontal bar of width 100% representing `cap`. Segments left to right: used (ink fill), spendable (empty with outline), reserve (hatched with a diagonal 45 degree 1 px line pattern, flat, no gradient). Ticks with text labels at 600 (soft target), cap minus reserve (hard stop, 850), and cap (1,000). Implemented as an inline SVG or CSS grid with a text equivalent: `role="img"` with `aria-label="412 of 1,000 credits used. 150 held in reserve. 438 spendable."`, and the same facts in the visible `<dl>`. The bar's end markers are labelled, so state is never colour-only. The numbers update reactively when scans spend credits.

### 13.3 States (`BudgetState`, FLOWS 10.1)

Thresholds are on `spendable = cap − used − reserve`.

| `state` | Condition | Header chip | Banner | Behaviour in the UI |
|---|---|---|---|---|
| `ok` | spendable at least 300 | "412 / 1,000" neutral | none | Everything enabled. |
| `slow` | spendable below 300 | "612 / 1,000 · slow" | Info: "Credits are getting low. Scans run every 24 hours instead of 12." | Everything enabled. Cost hints add "every 24 hours". |
| `manual_only` | spendable below 150 | "712 / 1,000 · manual" | Warn: "Credits are running low. Automatic scans have stopped. You can still rescan a site yourself." | Cron-driven "Next scan" labels read "Automatic scans stopped". Rescan allowed. |
| `exhausted` | spendable below 1 | "850 / 1,000 · out" | Error tone (not dismissible): "Credits are used up. Driftwatch has stopped scanning. You can still read everything, and alerts for existing changes still work." | Add site, Rescan, Pick pages submit, Simulate (rescan part) disabled with the reason. Sites flip to `paused_budget` as the cron finds them. Extraction waiting rows show "Analysis is waiting for credits." |
| `paused` | `settings.paused` (operator switch) | "paused" | Warn: "Scanning is paused by the operator. Reading still works." | Same disabled set as exhausted. |

The banner lives in the shell, so it appears on every route. Reaction to a refusal inside the page: any `BUDGET_EXCEEDED` error (from `requestRescan`, `sites.add`) shows the same text and does not duplicate the banner. It also refetches nothing (the query is already reactive).

### 13.4 Edge cases

| Case | UI |
|---|---|
| `budget.status` loading | Chip shows "…" and the panel shows a skeleton. The rest of the app does not wait for it. Buttons that need the state are enabled while loading, and the server decides (it always re-checks). |
| `budget.status` fails | Chip shows "credits ?" and the panel shows "Couldn't load credit usage." Buttons stay enabled, the server's `BUDGET_EXCEEDED` is authoritative. |
| `settings` row not created yet | The query falls back to constants (DATA_MODEL 4.13): `used: 0`, `cap: 1000`. No special UI. |
| State flips while a form is open | Disabled reasons update reactively. Form values stay. |
| State recovers (rollup lowers usage) | Banner disappears. Paused sites return to `watching` (server). Toast is not shown, it would be noise. |
| Provider 402 despite the guard | Server sets `exhausted` (FLOWS 10). Same UI. |
| Free credits are one-time or monthly | **[U]** (API F-7). The panel says "Credits for this event" and avoids promising a refresh date. |

---

## 14. State matrix (every route)

| Route | Loading | Empty | Error | Partial | Budget exhausted |
|---|---|---|---|---|---|
| `/` timeline | 6 row skeletons | first run, baselining, quiet, filtered, search (5.7) | boundary with Try again | pending/failed extraction marks | log readable, banner, Add site disabled |
| `/c/:id` | title and diff skeleton | not found, no diff, expired | boundary | pending extraction, truncated diff, failed alert | "Analysis is waiting for credits", migration skipped |
| `/sites` | 3 row skeletons | "No sites yet" | boundary | rows in `discovering`, `baselining`, `error` | rows `paused_budget`, Rescan disabled |
| `/sites/new` | preset tiles render immediately (static list) | n/a | inline errors (`INVALID_URL`, `QUOTA_EXCEEDED`) | n/a | form disabled with the reason |
| `/sites/:id` | header and tab skeletons | no changes yet, no runs yet | not found (`null`) or boundary | active run, partial last run, page errors | `paused_budget` chip, Rescan disabled |
| `/sites/:id/select` | row skeletons | zero candidates (root only with note) | `STATE_CONFLICT` redirect | manual URLs pending validation | submit disabled with reason |
| `/stack` | row skeletons | empty stack | boundary, inline validation | stale site rows dropped | unaffected (no credits) |
| `/settings` | per-section skeletons | no channels | per-section boundaries | mixed channel states | section 13 |

### 14.5 Full-page error

`FullPageError`: title "Driftwatch can't start", body "We couldn't reach the server. Check your connection and try again.", buttons "Try again" and "Reload". Shows the Sentry event id (text, selectable) when available so the builder can find it. Used only by `OwnerGate` and the root boundary.

### 14.6 Not found (`*`)

Title "Nothing here", body "That page doesn't exist." with links to Timeline and Sites.

### 14.7 Timeouts and slow states

| Wait | Threshold | Message |
|---|---|---|
| Any mutation | over 2 s | button keeps `busy`, no extra copy |
| Any mutation | over 10 s | "Still working…" under the button |
| Public action (`startConnect`, `refreshConnection`) | over 15 s (the server uses a 15 s Composio timeout, FLOWS 12) | error toast "Could not reach the service. Try again." |
| Discovery | over 30 s, 90 s | section 6.3 |
| Manual rescan | over 3 min | section 7.5 |
| Extraction | over 5 min | section 9.4 |

---

## 15. Keyboard shortcuts

Shortcuts are single keys (no chords with modifiers, so they do not clash with browser or assistive tech shortcuts) and are active only when focus is not in a text field, select, or an open dialog. `useHotkeys` enforces that. Every shortcut has a visible equivalent control (WCAG 2.1.4: they can be turned off, section below). Press `?` to open the shortcut sheet (a `<dialog>` listing them).

| Keys | Scope | Action |
|---|---|---|
| `/` | everywhere | Focus the search box (on the timeline) or navigate to `/?focus=search` from other routes. Does not type the slash. |
| `Esc` | search box, dialogs | Clear and blur the search box. Closes dialogs and the shortcut sheet. |
| `j` / `k` | timeline, search results, site Changes tab | Move the row cursor down and up. Scrolls the row into view with `scrollIntoView({ block: "nearest" })`. At the last loaded row, `j` triggers `loadMore(20)` when `CanLoadMore`. |
| `Enter` or `o` | timeline with a cursor row | Open the change. |
| `a` | timeline cursor row, change detail | Acknowledge. |
| `[` / `]` | change detail | Previous or next change in the originating list. |
| `s` | change detail | Toggle diff mode (unified and split). |
| `w` | change detail | Toggle line wrapping. |
| `n` / `p` | change detail, focus in diff | Jump to the next or previous hunk. |
| `e` | change detail | Jump to the first evidence line. |
| `c` | change detail | Copy diff. |
| `m` | change detail | Open the mute dialog (own sites only). |
| `g` then `t` | everywhere | Go to Timeline. |
| `g` then `s` | everywhere | Go to Sites. |
| `g` then `k` | everywhere | Go to Stack (`k` for "keywords"). |
| `g` then `e` | everywhere | Go to Settings (`e` for "endpoints", since `s` is taken). |
| `r` | site detail | Rescan (when enabled). |
| `?` | everywhere | Show or hide the shortcut sheet. |

Rules:
- Two-key sequences (`g` then a letter) time out after 1.2 s. A visually hidden live region announces "Go to…" while the sequence is pending.
- Shortcuts are disabled by a setting "Keyboard shortcuts" (checkbox at the bottom of Settings, stored in `localStorage` `driftwatch.hotkeys`, default on). When off, no key listener is attached.
- Non-Latin keyboard layouts: shortcuts are matched on `event.key` for letters and `event.code` for punctuation (`Slash`, `BracketLeft`, `BracketRight`), so `/` and `[` work on layouts where those are not shift combos. **[U]** test on at least a German layout (where `[` needs AltGr) and fall back to `Shift+[` style alternatives `<` and `>` if needed.
- Standard keyboard behaviour is never overridden: Tab order, Enter and Space on buttons and checkboxes, arrow keys in radio groups and selects.

---

## 16. Responsive behavior

Breakpoints (min-width, **[D]**): mobile base (360 to 639 px), tablet 640 px, desktop 1024 px, wide 1280 px. NFR-15 requires 360 px support. No horizontal page scroll at any width from 320 px up (diff and tables scroll inside their own container).

| Area | Mobile (360 to 639) | Tablet (640 to 1023) | Desktop (1024+) |
|---|---|---|---|
| Header | Wordmark, unread badge, credits chip (number only), search icon button. Nav moves to a bottom bar of 4 text+icon items (min height 48 px). Header is not sticky. | Top nav replaces bottom bar. Credits chip shows number and state. Header sticky. | Full header with search field visible (not collapsed), shortcut hint `/`. |
| Timeline | Single column, full bleed. Rail narrowed to 20 px. Row shows title, severity, kind, time. The diff preview is limited to 2 lines. Filters collapse behind a "Filters (2)" button that opens a full-height sheet (`<dialog>`). Search field is on top, full width. | Rail 28 px, preview 3 lines, filters inline in one row with wrapping. | Max width 880 px centered, preview 4 lines, filters inline. Optional right gutter shows the day's summary strip. |
| Change detail | Order: title block, marks, summary, extracted items, diff (unified only, wrap on by default), migration links, alerts. Actions in a sticky bottom bar (Acknowledge, Mute in an overflow menu). | One column, split mode available but defaults to unified. Actions inline top right. | Two columns (diff 65%, side column 35% sticky). Split mode default at 1100 px and above. |
| Diff viewer | Line numbers hidden below 480 px. Font 13 px. Horizontal scroll inside the diff unless wrap is on. | Line numbers shown. | Line numbers and split mode. |
| Add site | Presets as a single-column list. Picker rows 56 px tall, checkbox 24 px. Cost and submit in a sticky bottom bar. | Presets in 2 columns. | Presets in 3 columns, picker in a centered card of 760 px. |
| Sites list | Stacked cards, each with name, status, and a two-line meta. | Table without the Next scan column. | Full table. |
| Site detail | Tabs scroll horizontally if needed. | Tabs inline. | Tabs inline. Pages table full width. |
| Stack | Each item is a card, fields stacked. | Two fields per row. | Table-like rows. |
| Settings | Sections stacked. Index hidden, section anchors reachable from the page top via a "Jump to" select. | Stacked. | Sticky left index plus content column. |
| Budget meter | Same bar, tick labels move below and wrap. | Same | Same |
| Dialogs | Bottom sheets full width, max height 85 vh, drag handle not required (no gestures), Close button at the top. | Centered, 520 px | Centered, 520 px |
| Toasts | Bottom, full width above the bottom nav. | Bottom left, 360 px. | Bottom left, 360 px. |

Touch rules: all tap targets at least 44 by 44 CSS px (WCAG 2.5.5 is AAA, 24 px is the AA minimum in 2.5.8; the spec uses 44 as the design target **[D]**). Hover-only information has a visible or focus equivalent. Hotkeys are irrelevant on touch and the sheet hint is hidden there. `meta viewport` is `width=device-width, initial-scale=1` and zoom is never disabled.

Orientation and zoom: layouts survive 200% text zoom and 400% page zoom at 320 CSS px width (WCAG 1.4.4, 1.4.10 reflow). Use `rem` for type and spacing, `min()`/`clamp()` for column widths.

Print: not supported specifically. A change detail prints acceptably with the default stylesheet because the diff is text. Optional `@media print` removes header and banners and forces wrap.

---

## 17. Accessibility

Baseline: WCAG 2.2 level AA as the target **[D]** (PRD FR-FEED-5 sets the minimum: focusable cards, severity not by colour alone, diff contrast at least 4.5:1). Conformance is not claimed until tested.

| Area | Requirement |
|---|---|
| Landmarks | `<header>`, `<nav aria-label="Primary">`, `<main id="main">`, `<aside>` for the change detail side column, `<footer>` (version and source link). One `<h1>` per route, headings nest without skipping. Skip link "Skip to main content" is the first focusable element. |
| Focus | A visible focus ring on every interactive element (2 px `--focus`, 2 px offset, 3:1 against adjacent colours). Focus is never removed with `outline: none` unless replaced. On route change focus moves to the `<h1>` (tabindex -1) and the document title updates to "<Title> · Driftwatch". After deleting or dismissing something, focus moves to a logical neighbour. |
| Dialogs | Native `<dialog>` with `showModal()` (focus trap and inert background are built in). Escape closes. Focus returns to the opener. `aria-labelledby` points to the title. |
| Live regions | One polite region for toasts and counters, one assertive region for errors. Announcements are short. The timeline does not announce each new row, only the count of new changes (5.6). |
| Severity and kind | Text labels always present (`HIGH`, `MED`, `LOW`, kind words). Node shapes differ. The accessible name of `SeverityMark` is "High severity". Provisional state adds ", provisional". |
| Diff | Add and delete lines carry a visually hidden "added:" or "removed:" prefix and a visible marker character. Line numbers `aria-hidden`. The diff container is a labelled, focusable region (`role="region"`, `tabindex="0"`) so keyboard users can scroll it. Colour contrast per section 2.4 (9.88 and 9.20 for light, 9.47 and 9.48 for dark, all above 4.5:1). Split mode is a table-free layout using CSS grid with `role="presentation"`, and the reading order is left column then right column for each hunk, so it is also read as "removed … added …" in order. |
| Timeline list | `<ol>` of `<li>`, each row has one link. The unread mark is text ("unread") for assistive tech. The list has `aria-busy` while loading. Day groups are `<section aria-labelledby>`. |
| Forms | Every input has a visible `<label>`. Help text and errors are linked with `aria-describedby`. Errors have text, an icon, and `role="alert"` on first appearance. `autocomplete="off"` on URL and keyword inputs, `inputmode="url"` on the URL field. Required fields say "required" in text. |
| Page picker | Fieldset with a legend "Pages to watch". Checkbox labels contain the path and its tags. The counter announces changes politely. |
| Switches | `role="switch"` with `aria-checked` and a visible "On"/"Off" text. |
| Tabs (site detail) | Implemented as links in a `<nav>` with `aria-current="page"`, not ARIA tabs, to avoid arrow-key patterns that must be implemented fully. |
| Meter | `BudgetMeter` has a text equivalent (section 13.2). `<progress>` elements have labels. |
| Time | `<time datetime>` everywhere. Relative text has the absolute time in `title` and also appears on focus for keyboard users (the row's detail line includes the absolute date in the change header). |
| Motion | `prefers-reduced-motion` honoured (section 2.6). No auto-playing content, no flashing. |
| Colour schemes | `prefers-color-scheme` selects palette B. `forced-colors: active` (Windows high contrast): the node shapes and text labels carry the meaning, and add and delete lines keep their markers, so nothing is lost when backgrounds are overridden. Use system colours for borders (`CanvasText`). |
| Language | `<html lang="en">`. The viewer does not set `lang` on diff content, because the scraped language is unknown (leaving the page default is acceptable **[U]**). |
| Text resize | Line height at least 1.5 for body, paragraph spacing at least 2x font size is not forced to fit, text spacing overrides must not break layouts (WCAG 1.4.12). |
| Error identification | Errors say what happened and what to do, never only a code. Codes appear in small text for support ("code: COOLDOWN"). |
| Authentication | None (no cognitive tests). The owner key is invisible. |
| Test plan | Automated: `@axe-core/react` or `axe-core` through Vitest and Playwright **[U]** pick one at scaffold time, zero serious violations on the 6 main routes in light and dark. Manual: keyboard-only pass through add site, change detail and settings; one screen-reader pass (VoiceOver or NVDA **[U]** whichever the builder has) on the timeline and change detail; 200% zoom and 360 px reflow check. |

---

## 18. Copy and tone

Voice: calm, plain, like a careful colleague reading the diff with you. Short sentences. No hype, no exclamation marks, no emoji, no first-person plural "we" for the product doing things in a boastful way. Allowed uses of "we": the app reporting its own limits ("We couldn't read this page"). No assistant persona, no names, no "I".

| Rule | Example |
|---|---|
| State facts, then the next step | "Credits are used up. Driftwatch has stopped scanning." not "Oops, something went wrong." |
| Never claim safety or completeness | "No changes detected since Dec 15." not "All clear" or "You're safe". |
| Hedge model output exactly once, where it appears | "Model-written. Check it against the page." next to suggested fixes. Summaries are not hedged in every sentence. |
| Say what costs credits | "Rescan (about 8 credits)". |
| Name the thing, not the system | "Page removed" not "404 event processed". |
| Verbs on buttons | "Start watching", "Rescan", "Acknowledge", "Connect GitHub", "Load demo workspace". No "Submit", "OK". |
| Errors | What happened, what to do, no blame, no jargon, optional small code. "That doesn't look like a public web address." |
| Numbers | Use numerals, thousands separators ("1,000"), units attached ("12 h", "60 s"). Dates "Dec 16, 2026", times 24-hour with UTC in `title`. |
| Capitalization | Sentence case everywhere. Product term "Driftwatch" capitalized, "timeline", "stack", "baseline" (UI word: "first snapshot") lowercase. |
| Terms | Use "change" (not "diff event"), "scan" (not "crawl", unless the Firecrawl mechanism is discussed in a tooltip), "first snapshot" (UI) for baseline, "credits" for Firecrawl credits, "stack" for the user's libraries, "channel" for GitHub or Slack destinations, "demo data" for seeded rows. Avoid "monitor", "alert fatigue", "AI". |
| No AI wording | Do not name any model or vendor of the classifier. Use "analysis", "reading the diff" and "extracted". The word "AI" does not appear in the UI. |
| Severity words | `HIGH`, `MED`, `LOW` as labels. Descriptions: high "likely to break code or remove something you may use", medium "deprecation or behaviour change worth reading", low "minor, new, or docs only". These appear in a legend popover (a `<details>`) near the filter. |

Microcopy reference (final strings, for translation-free MVP):

| Where | String |
|---|---|
| Timeline title | "Timeline" |
| Search placeholder | "Search changes (e.g. deprecated, rate limit)" |
| Search hint | "The last word matches as a prefix. Other words must match exactly." |
| New rows pill | "2 new changes" |
| Pending extraction | "Reading the diff…" |
| Failed extraction | "Could not classify. Showing the raw diff." |
| Truncated diff | "Long diff, cut at the last full hunk." |
| Expired diff | "Full diff expired after 120 days. Summary and extracted items are kept." |
| Dropped items | "{n} model claim(s) dropped: the quote was not found on the page." |
| Acknowledge | "Acknowledge" and "Acknowledged" |
| Mute dialog | "Mute this page? Driftwatch will stop checking it. You can unmute it on the site's Pages tab." |
| Demo chip | "demo data" |
| Demo banner | "You are looking at demo data. Add a real site to start your own log." |
| Rescan | "Rescan" · "Scan in progress" · "Rescan available in {n} s" |
| Quota | "Daily limit reached. Resets at 00:00 UTC ({local})." |
| Budget exhausted | "Credits are used up. Driftwatch has stopped scanning. You can still read everything, and alerts for existing changes still work." |
| Alert rate limit | "Alerts paused today for this channel (limit 10 per day)." |
| No-backfill note | "Channels only get alerts for changes detected after they are connected." |
| Connect pending | "Waiting for you to approve access…" |
| Not found | "We can't find that. It may have been removed." |
| Footer | "Driftwatch reads public documentation. Severity is a guide, not a guarantee." |

---

## 19. Security and privacy in the UI (cross-reference to SECURITY.md)

| Rule | Implementation |
|---|---|
| Text only | No HTML rendering of scraped content. `dangerouslySetInnerHTML` banned, CI grep gate. Markdown is not rendered either: a summary with `**bold**` shows the asterisks. |
| Links | `ExternalLink` only for `http(s)`, with `rel="noopener noreferrer nofollow"`. Migration URLs and issue URLs go through it. Other schemes render as plain text. |
| Bidi and control characters | Neutralized in the diff viewer and extracted fields (section 9.3). |
| Owner key | In `localStorage` only. Never in URLs, logs, toasts or Sentry. `beforeSend` in `src/sentry.ts` strips it if it appears in a breadcrumb **[D]**. |
| Sentry | `dataCollection` off for user info, cookies and query params, replay masks all text and inputs (NFR-11), so diffs and quotes never leave the browser in replays. `Sentry.ErrorBoundary` fallbacks show the event id only. |
| CSP | `default-src 'self'` baseline from SECURITY 9. The UI uses no inline scripts, no remote fonts, no remote images (`img-src 'self' data:`). Site favicons or vendor logos are NOT fetched from third parties (FR-FEED-1 mentions a library logo: use a local monogram, first letter of `siteName` in a square, instead). |
| Composio redirect | `startConnect` returns a URL on Composio's domain **[U]** exact host. The UI opens it only if it is `https:` and refuses anything else. No `postMessage` listening. |
| Clipboard | Writes only. Never reads. |
| Credentials | There are no secret inputs in the UI. The user never pastes a token. |
| Rate limit feedback | Quota and cooldown errors are shown, never retried automatically. |

---

## 20. Additions and open points

These are places where the UI needs something the earlier docs do not define, or where the docs disagree. Each should be settled in the next docs pass. Until then the UI follows the "Interim" column.

| # | Item | Interim behaviour |
|---|---|---|
| O-UI-1 | `owners.addsToday` and `rescansToday` are not exposed by any query, so the UI cannot show remaining daily quota. | Show limits as static text, react to `QUOTA_EXCEEDED`. Optional later: `owners.quota` query. |
| O-UI-2 | `ChangeListItem` (API 3.5) has no `diffPreview`, which the timeline's "real diff in the log" design needs. `changes.diffPreview` exists on the table (DATA_MODEL 4.5, up to 600 chars, small). | Add `diffPreview: string` to `ChangeListItem`. Without it the rows omit the inline diff. |
| O-UI-3 | `SiteSummary` has no `isOwner`. | Treat sites with `presetId` or `isDemo` as shared. Add `isOwner: boolean`. |
| O-UI-4 | No function edits `ignorePatterns`, `alertAll`, `scanIntervalHours` or deletes a site or channel. | Show them read-only, "Turn off" for channels. |
| O-UI-5 | Migration search outcome is not stored (searched with no result versus not searched). | 10 minute heuristic in 9.5. Better: a field on `changes`. |
| O-UI-6 | No `notify.removeChannel`. The 4 channel limit can strand an owner. | Disable instead of remove. Operator can delete rows by hand. |
| O-UI-7 | No test alert function. | Not offered. |
| O-UI-8 | ARCHITECTURE 4.2 lists `notify.startConnect` and `notify.refreshConnection`, API 3.7 lists them in `notifyActions` (a Node file). | This file uses `api.notifyActions.startConnect` and `api.notifyActions.refreshConnection` (API.md wins for function paths because actions with `"use node"` live in action files). |
| O-UI-9 | PRD FR-FEED-1 mentions a library logo on each card. | Local monogram only (no third-party image fetch, SECURITY 9). |
| O-UI-10 | PRD names the demo button "Load demo workspace" (FR-FEED-4), FLOWS 14 says "Load demo data". | UI uses "Load demo workspace" on the first-run state and in Settings. Rows are labelled "demo data". |
| O-UI-11 | `changes.list` has no `kind` filter. | Kind filter works in search mode only (5.2). Add a `kind` arg later if wanted (an index `by_kind_detected` would be needed, it does not exist). |
| O-UI-12 | The `/sites/new`, `/sites/:siteId` and `/sites/:siteId/select` routes are not in FR-FEED-3. | Added here. |
| O-UI-13 | Whether the shared "Shared" sites list may be rescanned by any visitor. BACKEND 3 says system rows are read-only except rescan. | Allowed, subject to cooldown and quota (7.5). |

Unverified external facts this file relies on (all carry **[U]** inline): the router library version, the Convex client connection-state hook name, the exact `withOptimisticUpdate` shape for paginated queries, whether the Composio redirect host is a fixed domain, which Slack target form the send action accepts, icon licences, the testing library choices for accessibility. Font licences are no longer open: Fraunces, Space Grotesk and Commit Mono are OFL-1.1 via Fontsource (2.5, verified 2026-12-15). Verified in this pass: Convex pagination statuses and `initialNumItems`, `useQuery` returning `undefined` while loading and accepting `"skip"`, `ConvexError.data` on the client, and the Sentry React `ErrorBoundary` `fallback` function props (`error`, `componentStack`, `resetError`). Sources: https://docs.convex.dev/database/pagination , https://docs.convex.dev/client/react , https://docs.convex.dev/functions/error-handling/application-errors , https://docs.sentry.io/platforms/javascript/guides/react/features/error-boundary/ (read 2026-12-15).

## 21. Build order for the UI (4-day plan fit)

Matches PRD section 8. Each item is shippable on its own.

| Day | UI work |
|---|---|
| 1 (Dec 17) | Shell, `OwnerGate`, `AppHeader`, tokens (one palette), `ChangeRow`, static timeline against `changes.list`, `Sentry.ErrorBoundary`, sites list and `UrlForm` with preset tiles. |
| 2 (Dec 18) | `PagePicker`, `DiscoveryProgress`, `ScanProgress`, site detail (Changes and Pages tabs), `RescanButton` with cooldown, `DiffViewer` (unified, `diffJson` plus fallback), change detail header. |
| 3 (Dec 19) | `ExtractedItems`, `MigrationLinks`, `AlertHistory`, `ChannelsPanel` with the connect flow and polling, `StackEditor`, search box and filters, unread badge, acknowledge and mute. |
| 4 (Dec 20) | `BudgetPanel` and banners, `DemoControls`, split diff mode, responsive pass at 360, 768 and 1280 px, accessibility pass, dark palette if time, empty and error states audit against section 14, shortcuts sheet. |

Cut order if time runs out (first to cut first): intra-line highlight, dark palette, split diff mode, keyboard shortcuts beyond `/`, `j`, `k`, summary strip, `[` and `]` navigation, new-rows pill.

Build status (Dec 15): the add-site flow (`/sites/new`, `/sites/:siteId/select`), sites list, site detail (Changes, Pages, Scans, Settings tabs), settings with Composio channel cards and connect polling, and `BudgetPanel` are built against the existing queries and mutations. Known gaps against this spec: no toast system (inline status text is used), no `/stack` screen so the empty-stack warning in 10.6 is not shown, no "added by you" re-validation beyond the client precheck, and the `/sites/:siteId/select` redirect on `needs_selection` after discovery is handled by the route itself rather than a toast.
