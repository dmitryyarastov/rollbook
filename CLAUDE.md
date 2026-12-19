# Rollbook — agent guide

Personal BJJ training tracker for a single user (Dmitrii). Mobile-first PWA:
React 18 + TypeScript (strict) + Vite, vitest, no router, no state library,
hand-written service worker. Local-first: `localStorage` (`rollbook:v1`) is
the source of truth; background sync to a personal Supabase Postgres via
plain `fetch` against PostgREST (deliberately no supabase-js). Live at
https://dmitryyarastov.github.io/rollbook/ — **pushing to `main` deploys**.

Deep documentation lives in `docs/` — read the relevant file before touching
a system:

| Doc | Covers |
|---|---|
| [docs/architecture.md](docs/architecture.md) | module map, state ownership, data flow, render paths |
| [docs/data-model.md](docs/data-model.md) | types, localStorage shape, load()/defaulting migration idiom, demo seed |
| [docs/sync.md](docs/sync.md) | the whole sync protocol + the playbook for adding synced fields/entities |
| [docs/stats.md](docs/stats.md) | every derived stat's exact semantics |
| [docs/curriculum.md](docs/curriculum.md) | the tag vocabulary: canonical names + aliases (the fold at the boundaries), the owner's two-level hierarchy, ordering, judgment calls and rulings |
| [docs/skill-tree.md](docs/skill-tree.md) | the skill tree: branches and sub-groups from the curriculum hierarchy, leaves from the tags, progress from the log; owner rulings |
| [docs/design-system.md](docs/design-system.md) | Nocturne rules, tokens, component/CSS conventions |
| [docs/build-pwa.md](docs/build-pwa.md) | vite, service worker strategy, precache injection, deploy |
| [docs/testing.md](docs/testing.md) | suites, factories, what to update when changing X |
| [docs/operations.md](docs/operations.md) | Supabase ops, schema addenda, RLS, live-data inspection, recovery |

## Commands

```bash
npm run dev        # vite dev server, port 5173 (often already running) — SYNCS TO THE LIVE DB
npm run dev -- --mode nosync   # same, sync off (.env.nosync) — the only safe mode for clicking around with demo data
npm test           # vitest — all suites must pass before any commit
npm run build      # strict tsc + vite build + SW precache injection
npm run preview    # serve the production build (port 4173) — needed to test the SW
```

Browser console: `window.rollbook.seed()` loads deterministic demo data,
`window.rollbook.clear()` resets local. Neither touches the remote database
(`demo-` ids never sync), but **a real session/competition/promotion saved
through the UI syncs to the live database and cannot be deleted by the app** —
never save real-looking test entries (or tap Promote "to see it work") against
the live backend. **Editing the focus goal or adding a tag pushes too** — the
focus/tagList/settings blob goes up whenever `stateUpdatedAt` is stamped, even
with demo sessions loaded (on 2026-10-23 a "Set as focus" tap on seeded data
overwrote the live tag list; recovery in docs/operations.md). Run dev servers
with `--mode nosync` for any click-through.

## Working rules

- `npm test` and `npm run build` green before any commit.
- Commit only when the owner asks. A push to `main` is a deploy — treat it
  as one.
- Schema changes are SQL addendum sections appended to
  `supabase-schema.sql` (the app's key cannot run DDL). Sessions started in
  `~/training-hub` apply them through the project-scoped Supabase MCP server
  (`apply_migration`) after showing the owner the SQL — the full workflow,
  including hand edits to live rows and what the server cannot do (restore a
  paused project), is in [docs/operations.md](docs/operations.md). A new
  **column** on a pushed table must be live **before** deploying the build
  that pushes it (missing column = 400 = loud sync error); a new **table** is
  tolerated when missing (404 → data stays local until it exists). Without the
  MCP server, fall back to exact click-by-click dashboard instructions with the
  SQL in a copyable block.

## Hard invariants (violating any of these is a bug)

1. **Never UTC for calendar dates.** Dates are local `yyyy-mm-dd` built via
   `src/dates.ts` local getters only; `toISOString()` / `new Date('yyyy-mm-dd')`
   are banned for calendar math. Weeks start Monday.
2. **Stats are pure and clock-free.** No function in `src/stats.ts` may read
   the clock — anything date-relative takes `todayIso` explicitly. Every
   training aggregate takes `Session[]` only; the deliberate
   competition-aware exports are `historyFeed` (the render-only history
   interleave) and the goal milestones `medalMilestone`/`openGuardMilestone`
   (via `milestones`), which read competition placement/tags as goal
   evidence — competitions must never influence streak/hours/rounds. A
   "round" everywhere means free rolls **plus** positional ("specific")
   rounds: `sessionRounds(s) = rolls + specific` is the one definition every
   round stat goes through (see docs/stats.md).
3. **Promotions remain append-only.** Sessions and competitions support
   same-ID edits and reversible deletion. Keep content and visibility
   revisions separate and continue pulling before each upload. Use full
   history for sync and backup, active history for stats. Apply the Phase 3
   schema addendum before deployment (see docs/sync.md).
4. **Remote is untrusted.** Anon can insert/update (no auth yet); every pull
   goes through sanitizing mappers in `src/sync.ts`; remote never deletes
   local rows; ids starting `demo-` never sync in either direction.
5. **Timestamps are app-authoritative.** No `now()` defaults or triggers in
   the DB — they would corrupt last-write-wins for offline-delayed pushes.
   Records use `updatedAt`. Preferences carry independent `clocks` and a
   shared row version `stateUpdatedAt` for conditional writes. Local pending
   keys must never enter the remote payload.
6. **Whitelists are triple-declared** — TS union (`types.ts`), pull
   sanitizer (`sync.ts`), SQL check (`supabase-schema.sql`) — and must stay
   in lockstep: `RoundMin`, `SessionIntensity`, `CardioRating`, the competition
   `Placement`, the promotion `Belt` and its per-belt stripe cap (sanitizer
   leg: `isValidRank` in `src/belts.ts`), the session `time` HH:MM regex, and
   the session-duration and specific-round (0–1000) bounds — the `specific`
   total and each of the six `spec_*` format columns.
7. **Design is law** (see docs/design-system.md): Inter 400/500 only; accent
   `#9184d9` only as lines/borders/glows/text marks, never a large fill;
   outlined buttons; component CSS appended to `src/app.css` as ordered
   `/* ── section ── */` blocks; longhand font properties; form controls
   need explicit `font-family: inherit`. The belt hues in the `Belt` CSS
   section and the RPE heat marks (`Session intensity` + `Chart heat`
   sections — the 3px row edge and the 3px cap over a chart bar, warming
   from the accent to red for RPE 4–5, owner's call 2026-10-27) are the two
   deliberate non-token color exceptions (semantic, line/glyph-sized only) —
   not violations to fix, and not precedent.
8. **The precache contract**: `scripts/sw-precache.mjs` text-replaces the
   `const CACHE = …` and `const PRECACHE = …` lines in `public/sw.js` — keep
   those two lines' exact shape.
9. **The public key is public on purpose.** `src/config.ts` ships the
   Supabase publishable key; RLS (with DELETE revoked) is the protection.
   Never commit an `sb_secret_…` key.

## Context that saves you a wrong turn

- The user's classes run in the **evenings** (19:30 no-gi, 20:30 gi) but get
  logged the **morning after** — that's why `resolveWhen` maps a
  not-yet-passed picked time to yesterday, and why `LogForm.when` resets
  after each save while gi/roundMin stick.
- `Session.subsFor`/`subsAgainst` are **historical fields**: submission
  counting was retired from the UI in October 2026 (`makeSession` writes 0 for new rows;
  old rows still render a condensed subs stat). The positional "specific"
  rounds stepper took its place in the Log form, and the focus card tracks
  the **current week**, not a 30-day window — don't resurrect either old
  behavior casually.
- Specific rounds are **typed by format** (also October 2026): the gym runs
  2+2-minute positional swap rounds where each side plays both roles — six
  formats: closed guard, open guard, side control, mount, back control,
  turtle. The single list (key, Log label, history caption, curriculum
  order) is `SPEC_FORMATS` in `src/specific.ts`; the Log steppers and the
  SessionRow stats render from it, and `makeSession` stores
  `specBreakdownSum` plus any legacy unclassified rounds as `specific`, which stays the only field round stats
  read. Because every swap round trains both sides, the guard formats feed
  **both** the Passing and Guard retention characteristics, and the mount,
  side control, back control and turtle formats feed Top control (the
  escaping side has no attribute) — that crediting is deliberate, not
  double counting (one flat 25 XP per session per attribute). Legacy rows
  keep an untyped `specific` total with a zero breakdown.
- Tag ordering is display-time only; the persisted `tagList` is append-only
  master data. Tag **spellings** are canonical (`src/curriculum.ts — TAG_DEFS`:
  one name per technique plus aliases) and get folded at the boundaries —
  `store.load()`, the pull sanitizers, the save paths — never migrated in
  place; a rename is a `name` change with the old spelling kept as an alias
  (the 2026-10-28 rename normalized his live tags that way: Closed Guard →
  Closed guard, SLX → Single leg X, …). The hierarchy is the owner's own game
  map since 2026-10-28 (Standing & takedowns · Guard · Guard passing · Top
  control · Escapes & defense · Leg locks, with sub-groups where his tags
  cluster — Escapes & defense › Turtle defense holds Turtle defense and Panda
  since 2026-10-30), not the Gracie Barra groups it replaced; it has three
  documented judgment calls (Escapes → directly on Escapes & defense, Half
  guard → Guard › Half guard, Darce → Top control › Back & turtle) and a list
  of owner rulings pinned by tests — don't "fix" them casually.
- The six characteristics in `src/xp.ts` (passing, guard retention,
  takedowns-gi, wrestling-nogi, leg locks, top control — labelled "Top
  control / Pinning") are the owner's chosen **lifelong attribute set** — the
  SET changes only by his call (an RPG character sheet he upgrades across his
  whole BJJ journey, deliberately his standing motivation). Separate side
  control / back control / turtle attributes were tried and rolled back on
  2026-10-20 at his request: all pinning work, tags and swap rounds alike,
  stays one attribute. Tag matchers may grow freely. XP/levels store
  nothing — pure derivations from logged history — and the formulas are
  pinned by `xp.test.ts`; changing one silently recomputes every level
  across all history, so change deliberately, never casually (see
  docs/stats.md).
- **Belt rank is the one stored character attribute** (October 2026): it is
  awarded by a coach, not derivable from history, so it lives as append-only
  `Promotion` rank events (`src/belts.ts`, Progress → Levels belt card). The
  ladder is the IBJJF-style adult one — white → blue → purple → brown with
  0–4 stripes each, then black with 0–6 degrees. The current rank comes from
  `rankTimeline`: per date only the latest-created event counts, so **a
  correction is a new event that re-enters the mistaken day** (Undo promotion
  does exactly that), never an edit; future-dated events are ignored until
  their date. Don't add an edit or delete path for rank history. Rank feeds
  no stat and no XP.
- The UI recreates a high-fidelity handoff (`~/Downloads/design_handoff_rollbook/`,
  may not exist on every machine — `src/app.css` is the faithful transcription).
- Sessions logged before the When picker existed may carry morning-shifted
  dates/titles; that's known historical data, not a bug to hunt.
- No settings UI exists **by design** (per the handoff); `weeklyGoal` and
  `showMilestones` are storage-only knobs.
- **The skill tree stores nothing and keeps no tree data in code** (October
  2026, Techniques → Skill tree): branches are the curriculum branches,
  sub-groups the curriculum sub-groups, leaves are the tags themselves (every
  list or session-borne tag, dim until trained), progress
  is the characteristic scale (25/60 flat grants, 50/25 curve) derived in
  `src/tree.ts`; typed swap rounds light positions — the sub-group, its branch
  and the other role's place (`SPEC_GROUPS`; pin rounds light Escapes &
  defense in the tree, turtle rounds through its Turtle defense sub-group,
  but feed no attribute). The owner rejected importing his curated
  RPGreal tree — don't re-propose a hand-built node tree; a tag joins the
  right node through its `TAG_DEFS` place.
  "Set as focus" on a leaf writes the weekly focus (see docs/skill-tree.md).
- Perf posture: the app is deliberately simple — `useMemo` guards the
  per-keystroke/per-toggle paths; `React.memo` on rows was considered and
  rejected (API churn for negligible gain). The SW serves hashed assets
  cache-first (immutable), navigations network-first (deploy freshness).
