# Architecture

Rollbook is a single-user, mobile-first BJJ training tracker PWA: React 18 + TypeScript strict + Vite, no router, no state library, no supabase-js. `localStorage` (`rollbook:v1`) is the UI's source of truth; Supabase PostgREST sync is a background convenience layered on top (see [sync.md](sync.md)). The whole app is one React tree rooted at `src/App.tsx`; everything below it is props down / callbacks up. There is deliberately no context, no reducer, no global store — `AppData` is small enough that a single `useState` plus immutable functional updates covers it.

## Module map

Every file in `src/`, one responsibility each:

| File | Responsibility |
|---|---|
| `src/main.tsx` | Entry point: imports Inter 400/500 (self-hosted @fontsource), `nocturne.css`, `app.css`; mounts `<App/>` in StrictMode; registers `sw.js` in prod builds only (failure swallowed — offline is a nice-to-have). |
| `src/App.tsx` | Connects storage, sync, logging, tabs and the active history passed to analytics. |
| `src/useLogbook.ts`, `src/logging.ts` | Drafts, templates, date resolution, edits, reversible deletion and Undo. |
| `src/store.ts` | Browser persistence, recovery snapshots, useAppData and IDs. Re-exports the history codec. |
| `src/historyCodec.ts` | Defaults, decode, validation via validateHistory and legacy normalization without browser storage. |
| `src/types.ts` | The entire domain vocabulary: `Session`, `Competition`, `CompMatch`, `Promotion` (belt rank event), `AppData`, `FocusGoal`, `Settings`, form types (`LogForm`, `CompForm`), UI unions (`Tab`, `GiFilter`, `LogMode`), value whitelists (`RoundMin`, `SessionIntensity`, `CardioRating`, `CompOutcome`, `Belt`). |
| `src/dates.ts` | Local-date helpers (`toIso`, `parseIso`, `addDays`, `mondayOf`, `daysBetween`, formatters, `resolveWhen`, `autoTitle`, `toHhmm`, `fmtTime`). Enforces the project-wide ban on UTC APIs for calendar dates; weeks are Monday-start. |
| `src/training.ts` | Read-only training load, time breakdowns, weekly comparisons and calendar summaries. |
| `src/reports.ts` | Inclusive date selection, comparison calculations and CSV serialization. |
| `src/components/TrainingReports.tsx` | Temporary report controls, comparison table and local downloads. |
| `src/stats.ts` | Overview training numbers (XP excepted — that's `src/xp.ts`), as pure functions of `(Session[], todayIso)` — competitions are type-excluded so they can never affect stats (see [stats.md](stats.md)). Also `historyFeed` (the one function that takes competitions, for display interleaving) and `withSessionTags`. |
| `src/xp.ts` | The XP/gamification layer: session/comp XP formulas, `totalXp`, the `levelFromXp` curve (`characterLevel`), per-day `yearXp` buckets, and the six lifelong `CHARACTERISTICS` (owner-chosen set) with their flat per-entry grants. Pure derivations from logged history — nothing stored or synced. Imports `sessionRounds` from stats and `groupOfTag` from curriculum (one-way, no cycles); deliberately competition-aware, unlike stats aggregates (see [stats.md](stats.md)). |
| `src/tree.ts` | The skill tree: `skillTree(tagList, sessions, competitions)` — one branch per game-map group, one node per sub-group that has a leaf or XP, every tag a leaf (dim until trained), progress on the characteristic scale (`SESSION_CHAR_XP`/`COMP_CHAR_XP`, `characteristicLevel` from `src/xp.ts`), typed rounds lighting positions (sub-group + branch, both roles) via `SPEC_GROUPS`. Pure, clock-free, nothing stored, deliberately competition-aware like `src/xp.ts`; imports `curriculum`, `stats` (`withSessionTags`) and `xp` one way (see [skill-tree.md](skill-tree.md)). |
| `src/belts.ts` | Belt rank — the one character attribute that is awarded, not derived, hence stored as `Promotion` events (see [data-model.md](data-model.md)). Pure, clock-free functions over those events: the ladder (`BELTS`, `BELT_LABEL`, `maxStripes` — 4 stripes per colored belt, 6 degrees on black), `isValidRank` (shared by `load()` and the `fromPromoRow` sanitizer), `nextRank`, `rankLabel`/`promotionLabel` copy, `promotionsAsc` (raw log), `rankTimeline` (the effective history: per-date latest-created wins, future dates ignored, duplicates collapsed), `currentRank` and `undoTarget` (both over the timeline), `rankOrder`, and `isPromotionDate` (see [stats.md](stats.md)). Imports only types. |
| `src/curriculum.ts` | The technique-tag vocabulary: canonical spellings with aliases (`TAG_DEFS`, `canonicalTag`/`canonicalTags` — the fold `load()`, the pull sanitizers and the save paths apply), the owner's two-level hierarchy (`CURRICULUM_GROUPS`, `CURRICULUM_SUBGROUPS`, `placeOfTag`/`groupOfTag`/`subgroupOfTag`) and display-time ordering (`groupTagsByCurriculum`, `orderTagsByCurriculum`); exact-name lookup, no heuristics (see [curriculum.md](curriculum.md)). `groupOfTag` also feeds the characteristic matchers in `src/xp.ts`; `placeOfTag` files the skill tree's leaves. Imports nothing. |
| `src/specific.ts` | The gym's specific-training formats (2+2-minute positional swap rounds, each partner playing both roles): `SPEC_FORMATS`, the single list (key, Log label, history caption) in curriculum order — Closed guard, Open guard, Side control, Mount, Back control, Turtle — and `specBreakdownSum` (typed rounds across every format; app-written rows keep it equal to `specific`). Read by the Log steppers, SessionRow, `saveSession`, and the `recoversBreakdown` tie-break in `src/sync.ts`; the `matchesSpecific` predicates in `src/xp.ts` name formats explicitly, so a new format needs a deliberate crediting decision there. Imports only types. |
| `src/demo.ts` | `demoData(todayIso)` — deterministic demo seed (explicit showcase window + mulberry32 PRNG filler) reproducing the design handoff's dashboard through the real stats functions, plus two comps and a two-event rank history. All ids are `demo-` prefixed so they never sync. |
| `src/sync.ts` | Paginated pulls and re-exports for sync callers. |
| `src/syncRows.ts` | PostgREST row mapping and sanitization. |
| `src/reconcile.ts` | Entity merges, visibility and tie-breaking. |
| `src/preferences.ts` | Per-field clocks and additive tag merging. |
| `src/outbox.ts` | Local queue, delta planning and conditional writes. |
| `src/useSync.ts`, `src/syncRunner.ts` | React lifecycle and serialized sync with bounded retry delays. |
| `src/config.ts` | Supabase constants (`SUPABASE_URL`, `SUPABASE_ANON_KEY` — public by design, `SYNC_USER_ID='dmitrii'`) and the `SYNC_ENABLED` kill switch (empty strings = fully local app; `VITE_SYNC_OFF=1`, set by `.env.nosync` via `npm run dev -- --mode nosync`, forces it off for dev click-throughs — see [operations.md](operations.md)). |
| `src/nocturne.css` | Nocturne design-system tokens + base styles, transcribed from the handoff (Google Fonts @import dropped in favor of @fontsource). Do not edit casually — see [design-system.md](design-system.md). |
| `src/app.css` | All component CSS, appended as ordered `/* ── section ── */` blocks, BEM-lite class names. The faithful transcription of the design handoff. |
| `src/vite-env.d.ts` | Vite client type reference. |
| `src/components/TabBar.tsx` | Bottom nav: the `TABS` array (id/label/icon), renders the five tab buttons, `aria-current` on the active one. |
| `src/components/Chip.tsx` | Toggle chip (`filter`/`dur`/`tech` size variants), `aria-pressed`. |
| `src/components/Stepper.tsx` | +/− stepper button (`lg`/`sm`, optional accent). |
| `src/components/SessionRow.tsx` | Session history row; the right slot shows combined rounds (`sessionRounds` = rolls + specific), the summary includes whole duration/RPE when known, a logged RPE also sets `.srow--rpe{n}` (the left heat rail), and an optional expanded accordion panel shows per-type specific rounds (one stat per non-zero format, from `SPEC_FORMATS` — the untyped SPECIFIC total only on legacy rows with a zero breakdown), a condensed subs stat on historical rows only, round length, and tags. Root is a `<button>`, children are `<span>`s (valid HTML inside a button). |
| `src/components/SplitBar.tsx` | `SplitBar` — one stacked gi / no-gi bar (gi at the base, no-gi above, `flex-grow` by rounds, caller-owned pixel height, `current` for the bright shades) inside a `.barstack` that adds a 3px heat cap above the bar when the period has a mean `rpe` (`rpeStep` rounds it to the ramp's nearest step; no rounds or no RPE → no cap) — used by the Home week bars and the Progress 12-week chart — and `BarLegend`, the gi / no-gi / avg-RPE key under each. Presentational only. |
| `src/components/CompRow.tsx` | Competition history row, same accordion pattern; computes the W-L(-D) record, shows matches/cardio/notes when expanded. |
| `src/components/FocusCard.tsx` | "Focus this week" card, shared by Home and Techniques (`variant` prop moves the % readout); pencil toggle opens the inline edit panel (title input + curriculum-ordered linked-tag picker). |
| `src/components/BeltGlyph.tsx` | The belt drawn small: belt-colored body, rank bar near the tip, one tick per stripe/degree (`sm` on Home, `md` on the belt card); `role="img"` with the `rankLabel` as its name. Presentational only. |
| `src/components/BeltCard.tsx` | The Progress belt card: current rank + "since" line from `currentRank`; a one-rung Promote button (`nextRank`) with inline Confirm/Cancel; an Undo promotion button when `undoTarget` offers one; a pencil-toggled panel (✕ cancels without saving) to set any belt/stripes on any date ≤ today — Save is disabled with a message for an empty or future date (`isPromotionDate`); the history is `rankTimeline` newest-first (last six), never the raw log. Every path calls `onAdd(rank, dateIso)` (→ `App.addPromotion`, which re-validates) — it never edits or deletes an event. |
| `src/components/SkillTree.tsx` | The Techniques skill-tree outline: one collapsible card per branch (caret, label, "explored / total", LV chip, level track), its direct tag rows inside (label, LV, 40px track; dim when untrained, accent + Target glyph for the focus tag) followed by collapsible sub-group rows whose leaves nest under a guide line, a single-select in-place detail (sessions · comps · last trained, XP to next level, **Set as focus**). Open set and selection are component-local. Formats "last …" with `daysBetween` from the caller's `todayIso`. |
| `src/screens/Home.tsx` | Dashboard: under the header, a rank row when a rank exists (small BeltGlyph + `rankLabel`, e.g. "White belt · 4 stripes"), then the character-level row (LV chip + 3px progress bar + into/need XP, from `characterLevel(totalXp(…))`), week hero + stacked gi / no-gi day bars (`SplitBar` over `weekSummary().bars`, with `BarLegend`), streak and specific-rounds ("Specific · week") cards, FocusCard, 3 most recent history entries, sync-status label. |
| `src/screens/Sessions.tsx` | Searchable history and expandable rows. App holds temporary filters across navigation. |
| `src/historySearch.ts` | In-memory index, selection and aggregate calculations for matching entries. |
| `src/components/HistorySearch.tsx` | Search, filters and separate training and competition totals. |
| `src/screens/Log.tsx` | Log mode switch, shared date and format controls, training form and WhenCard. |
| `src/components/CompetitionFields.tsx` | Competition form and match editor. |
| `src/limits.ts` | Round, points and match limits shared across input and data boundaries. |
| `src/screens/Techniques.tsx` | The FocusCard, 30-day most-worked bars, the **Skill tree** section (`SkillTree` over `skillTree(...)` from `src/tree.ts`; its "Set as focus" goes through the screen's existing `onChangeFocus` → `App.setFocus`), then the all-tags cloud grouped by branch, each block showing the branch's direct tags and one labelled cloud per sub-group. |
| `src/components/Training.tsx`, `src/components/TrainingCalendar.tsx` | Progress views for weekly trends and selectable monthly activity. Local view state only. |
| `src/screens/Progress.tsx` | Overview, Training and Calendar selector. Overview contains the streak ring, then the Levels section (the BeltCard first — it receives `data.promotions` and the `onAddPromotion` callback — then character level from `characterLevel(totalXp(...))` plus the six characteristic cards from `characteristics`, each with a sessions-to-next hint via `sessionsToNext`), 12-week volume bars (stacked gi / no-gi `SplitBar`s over `volume12wSplit`, with `BarLegend`), flame rows (with all-history "best ×N" markers via `bestWeeklyStreak`), year totals, the Experience section (four XP tiles + year sparkline from `yearXp`), milestones (gated on `settings.showMilestones`). (The Skill tree section lived here 2026-10-23 → 10-27 before moving to Techniques.) |
| `src/*.test.ts` | Vitest suites colocated with their subjects: `dates`, `stats`, `xp`, `tree`, `belts`, `specific`, `store`, `sync`, `curriculum`, `demo` (see [testing.md](testing.md)). |

Outside `src/`: `index.html` (shell + manifest link), `public/sw.js` + `public/manifest.webmanifest` + `public/icons/` (PWA shell), `scripts/sw-precache.mjs` and `scripts/make-icons.mjs` (build helpers), `vite.config.ts` (`base:'./'` for the GitHub Pages `/rollbook/` mount, vitest `environment:'node'`), `supabase-schema.sql` (owner-run DDL + addenda), `.env.nosync` (`VITE_SYNC_OFF=1`, loaded by `npm run dev -- --mode nosync` — the sync-off dev server), `.claude/launch.json` (the desktop app's dev-server entry, kept on that flag). Details in [build-pwa.md](build-pwa.md) and [operations.md](operations.md).

## State ownership

**Persistent state** — exactly one owner: `App` holds the full `AppData` via `src/store.ts — useAppData`. `readHistory` validates the initial snapshot before mounting the tracker or sync. `useAppData` exposes a stable `update(fn)` and persists changed snapshots in a layout effect. The recovery panel reads the previous save and archived original. `AppData` = `sessions` + `competitions` + `promotions` (per-row `updatedAt`, independent visibility for sessions and competitions) + the state blob (`tagList`, `focus`, `settings`, stamped independently with a shared row version — see [sync.md](sync.md) for the sync protocol, [data-model.md](data-model.md) for shapes). There is no settings UI by design; `weeklyGoal`/`showMilestones` are storage-only knobs.

**Transient state hoisted to `App`** (survives tab switches on purpose):

- `tab: Tab` — the active screen.
- `expandedId` — which history row's accordion is open (shared by the Home→Sessions deep link).
- `filter: GiFilter` — Sessions screen filter.
- `form: LogForm` — the training log form. After save, counts/tags/`when` reset, whole duration/RPE reset to 60/3, and only `gi`/`roundMin` persist (sticky preferences vs per-session facts).
- `logMode: LogMode` + `compForm: CompForm` — Log screen mode toggle and the competition form; both forms keep their state across a mode switch.
- `useLogbook` saves forms and templates in a separate browser key. The undo action lasts until dismissal, a new action or a reload.

**Transient state that stays local** (resets when its component unmounts — including on every tab switch, because of the `key={tab}` remount, see below):

- `FocusCard` — `editing` (is the inline edit panel open).
- `SkillTree` — `open` (the set of expanded branches) and `selected` (the one tag row showing its detail).
- `BeltCard` — `confirming` (the Promote confirmation), `editing`, and the editor drafts `draftBelt`/`draftStripes`/`draftDate` (re-seeded from the current rank and today each time the panel opens; nothing reaches `App` until Save).
- `Log` — `adding` + `newTag` + the `committed` ref (the inline new-tag input; the ref dedupes Enter-then-blur double commits).
- `WhenCard` (private to `src/screens/Log.tsx`) — `now`, a 30-second-interval live clock so the "today/yesterday" caption tracks the wall clock the same way save-time `resolveWhen` will.
- `App`'s `useTodayIso` — `todayIso`, re-evaluated every 60 s; since `toIso` returns an identical string until midnight, React's `Object.is` bailout means the interval only causes a real re-render at the date rollover.
- `useSync` owns progress, a reference to committed data and a disposable runner.

## Data flow

User edits go through `useSync.change`. The functional updater enqueues affected keys with the payload. The store persists before the debounced cycle starts. Recovery and demo controls are separate from the ordinary write path.

Each cycle reads all tables, merges, plans conditional writes and removes acknowledged work. The runner invalidates stale cycles when a new edit arrives. Remote changes go through the raw store updater to avoid enqueuing echoes. See [sync](sync.md).

## Render paths

`App` is the only stateful ancestor of the screens, so every App-level state change (data or hoisted UI state) re-renders `App` and its currently mounted screen; there is no memoized component boundary below it. (Component-local state — FocusCard `editing`, BeltCard's confirm/editor state, SkillTree's open set and selection, WhenCard's clock — re-renders only its own component.)

- **Every keystroke in Log re-renders `App`** (form state is hoisted). The expensive derivation on that path — curriculum-ordering the tag list — is `useMemo`'d in `App` (`logTagList`, deps `data.tagList`/`data.sessions`), so keystrokes re-run only cheap JSX.
- Screens guard their own per-interaction paths with `useMemo`: `Sessions` memoizes the filtered `historyFeed` (accordion toggles re-render the screen but not the feed computation), `Home` memoizes week/streak/recent/level/rank (the XP level rides in the existing memo — `data.competitions` was already a dep for `recent` — and `currentRank` added `data.promotions` to the deps), `Techniques` memoizes counts + curriculum sections + the whole-history `skillTree` build (deps `data.sessions`, `data.competitions`, `data.tagList`, `todayIso`), so the tree's own open/select toggles (component-local state in `SkillTree`) don't re-walk history. `Progress` has no per-keystroke/per-toggle interactions, so its light stats stay inline, but the whole-history work — the three `bestWeeklyStreak` walks, `yearXp` buckets, and `characteristics` — is memoized on `[data.sessions, data.competitions, data.focus.tag, goal, st.weeks, todayIso]` so sync-status re-renders don't re-walk history. BeltCard derives `currentRank`/history inline on every render — the event list is a handful of rows, so it carries no memo.
- `React.memo` on row components was **deliberately rejected**: it would force API churn (stable per-row handlers) and row render cost is negligible at realistic n. Do not add it reflexively.
- Recurring re-renders: sync status transitions (a handful per cycle); the `WhenCard` clock every 30 s while the training log form is mounted; `useTodayIso` only at midnight (see bailout note above).

## Tab model (no router)

Navigation is plain state: `Tab = 'dash' | 'history' | 'log' | 'tech' | 'progress'` (`src/types.ts`), a `tab` useState in `App`, conditional rendering of exactly one screen, and `src/components/TabBar.tsx` at the bottom. No URLs, no history integration — back button behavior is the browser's, by design for an installed PWA. The `<main className="screens" key={tab}>` wrapper is **keyed by tab**, so switching remounts the subtree: scroll position resets (per the handoff) and screen-local state (FocusCard `editing`, BeltCard's pending confirmation and unsaved editor drafts, SkillTree's open branches and selected row, Log's new-tag input, WhenCard's clock) resets — while everything meant to survive a switch is hoisted to `App` (see State ownership). `pickTab` also clears `saved`. Cross-screen navigation exists in exactly two places: Home's "See all" (`pickTab('history')`) and a recent-row tap (`openSession(id)`: sets `expandedId` and jumps to Sessions; on Sessions itself the same handler toggles the accordion). Adding a screen = extend the `Tab` union, add a `TABS` entry, add a conditional branch in `App` — nothing else.

## `window.rollbook` helpers

An `App` effect installs `window.rollbook = { seed, clear }` (removed on unmount). `seed()` replaces the entire `AppData` with `demoData(today)`; `clear()` replaces it with `emptyData()`. Both flow through the normal `update` → persist path, so they overwrite localStorage. Neither touches the remote: `demo-` ids are filtered by `isPushable` in both push and merge directions, and neither helper calls `requestPush`. Consequence worth knowing: on a device with sync enabled, `clear()` empties local state but the next pull cycle merges every real remote row back in — local clearing is not remote deletion (the app cannot delete remote rows at all; see [operations.md](operations.md)).

## Where do I add…

| Change | Touch points | Full playbook |
|---|---|---|
| A new screen | `Tab` union in `src/types.ts`; `TABS` in `src/components/TabBar.tsx`; a conditional branch in `src/App.tsx`; a `src/screens/*.tsx` file; a new `/* ── section ── */` CSS block appended to `src/app.css`. Hoist to `App` any state that must survive tab switches. | [design-system.md](design-system.md) for the CSS rules |
| A new field on `Session` | `src/types.ts — Session`; defaulting in `src/store.ts — load` (old blobs lack it); `src/sync.ts — toRow` + `fromRow` (with a sanitizer); a column addendum in `supabase-schema.sql` **applied before deploy** (missing column = 400 = loud sync error); form plumbing in `src/types.ts — LogForm` / `src/App.tsx — saveSession` / `src/screens/Log.tsx`; tests. If the value set is a whitelist it is triple-declared: TS union + pull sanitizer + SQL CHECK, in lockstep. | [data-model.md](data-model.md) + [sync.md](sync.md) |
| A new derived stat | A pure function in `src/stats.ts` or `src/training.ts` taking `(Session[], …, todayIso)` — never `Competition[]`, never `new Date()` inside; render it in a screen (wrap in that screen's `useMemo` if it sits on a per-toggle path); a test in `src/stats.test.ts`. XP-flavored derivations go in `src/xp.ts` instead (one of the two derivation modules allowed to read competitions — the other is `src/tree.ts`), tested in `src/xp.test.ts`. | [stats.md](stats.md) |
| A skill-tree change | Structure and grants in `src/tree.ts` (`SPEC_GROUPS` for typed rounds; tag placement is `TAG_DEFS` in `src/curriculum.ts` — the tree keeps no data of its own); the outline in `src/components/SkillTree.tsx`; tests in `src/tree.test.ts`. | [skill-tree.md](skill-tree.md) |
| A new synced entity | Model on `Competition` (or `Promotion`, the smallest worked example — 2026-10): type in `src/types.ts` (with `id`/`date`/`createdAt`/`updatedAt` so `mergeById` applies); array on `AppData` + `load` defaulting; mappers + merge wiring in `src/sync.ts` (`pullAll` and `outbox.ts`, report partial for optional tables); a table addendum in `supabase-schema.sql` with RLS and DELETE revoked; give mutable records independent revision guards. | [sync.md](sync.md) + [operations.md](operations.md) |
| A new technique-tag mapping, or a rename | A `t('Canonical name', 'place', [aliases])` entry in `TAG_DEFS` (`src/curriculum.ts`) + `src/curriculum.test.ts`; a rename is a `name` change with the old spelling added as an alias — the boundaries fold stored data, nothing is migrated. Unknown tags already fall into the trailing Other group by design. | [curriculum.md](curriculum.md) |
| Anything under `public/sw.js` / the build | Mind the precache contract: `scripts/sw-precache.mjs` text-replaces the two `const CACHE`/`const PRECACHE` lines — keep their exact shape. | [build-pwa.md](build-pwa.md) |
