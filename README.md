# Rollbook

Personal BJJ training tracker — a mobile-first PWA built from the
`design_handoff_rollbook` bundle (Nocturne design system, high-fidelity).
Single user, no accounts: `localStorage` is the source of truth, with
optional background sync to a personal Supabase project (see below).

Five screens behind a bottom tab bar; the raised center tab is the
~30-second post-class logging flow, with a Training / Competition toggle —
competition entries record matches (outcome, points, submission), one
cardio rating for the event, a podium placement, the techniques worked,
and what worked / what didn't. Training entries record free-sparring rounds
and positional ("specific") rounds typed by the gym's 2+2-minute swap
formats — closed guard, open guard, side control, mount, back control,
turtle — plus round length and whole-session duration with 1–5 RPE for
the training analytics in Progress.
The character also carries a belt rank: Progress shows the current belt and
stripes with a one-tap Promote button for the next stripe or belt, and a
pencil to set any rank on any past date.

System documentation for contributors (and AI agents) lives in
[docs/](docs/) — architecture, data model, sync protocol, stats semantics,
curriculum mapping, design system, build/PWA, testing, and operations —
with [CLAUDE.md](CLAUDE.md) as the entry point and invariants digest.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # vitest — dates/stats/xp/tree/belts/specific/curriculum/store/sync/demo suites
npm run test:browser  # fresh production build and isolated regression tests in installed Google Chrome
npm run build      # typecheck + production build + SW precache injection
npm run preview    # serve the production build
npm run icons      # regenerate public/icons PNGs from the SVG mark (sharp)
```

Try it with data: open the browser console and run

```js
window.rollbook.seed()   // deterministic demo history (~7 months)
window.rollbook.clear()  // back to a fresh empty app
```

The app itself starts empty; the seed is for demos and development.

## Install on a phone

Serve `dist/` from any static host (HTTPS), open it on the phone, and use
"Add to Home Screen". The service worker precaches the app shell at first
visit, so it opens and works fully offline afterwards. Icons/manifest cover
Android (incl. maskable) and iOS (`apple-touch-icon`).

## Logging and corrections

- Leave the training date on **Auto** to keep the morning-after shortcut.
  Pick an explicit date to backfill a class or competition. A class can
  have an unknown time. Select **Technique only** for a zero-round class.
- **Repeat last session**, **Class templates** and **Duplicate** prefill a
  draft for review. They omit dates, start times, notes and submission
  history. The app asks before saving a possible duplicate.
- Open an entry in **Sessions** to edit it. Saving a correction keeps the
  original ID. The latest action has an **Undo** button. Deleted sessions
  and competitions remain in backups and can be restored in **Sessions →
  Deleted** after restarting. They do not count toward training stats or XP.
- Drafts, unfinished edits and templates are local to this browser. Clearing
  site data removes them. They are outside the training history JSON export.
  Saved notes sync with the rest of the session, so avoid sensitive details
  on a shared deployment.

### Required before deploying Phase 3

Export a backup first. Run only the **Phase 3 logging** section at the end
of [supabase-schema.sql](supabase-schema.sql) on an existing installation.
This adds session notes and two visibility columns to both history tables.
No existing columns or rows are removed. New uploads require these columns.
Refresh every device after deployment. Older clients can show deleted entries
and include them in totals. See [sync details](docs/sync.md).

## Search and filter history

Open **Sessions** and enter words from a title, note, date, technique, submission or competition reflection. Words can match different fields in the same entry. Technique aliases such as SLX are searchable. Use **Filters** to choose a date range, technique or entry type. Training has activity and intensity filters. Competitions have match result and placement filters. Combine these with Gi or No-Gi.

**Results summary** separates training totals from competition records. A match result selects entire events, so the summary includes all matches at those events. Deleted entries are searchable separately and excluded from totals. **Clear all** returns to active history.

Search text and filters stay in memory during navigation and edits. Opening recent history from Home resets the filters. Reloading the app clears them. They are never stored in backups or synced.

## Weekly review

Open **Progress → Training → Weekly review**. Use the arrows to revisit
earlier weeks and **This week** to return. Compare planned classes with
logged sessions day by day. The weekly target includes extra sessions.
Schedule adherence uses matches and missed classes, with today's unmatched
plans still open.

Check class time, rounds, load and training days alongside drill targets
and recovery ratings. Expand **Techniques in the log** for session counts.
**Open planner** and **Open journal** take you to the reviewed week.
The review reads existing data. Recovery and reflection status depend on
the check-ins and journal entries available on this device.

## Monthly and yearly reviews

Open **Progress → Training → Month & year**. Choose **Monthly** or
**Yearly** and move between periods with the arrows. The current period
compares with the same dates in the prior month or year, up to its last
available date. Completed periods compare in full.

Choose sessions, rounds, time or load and tap a bar for its dates and
total. Use **Review month** to go from a year to a month, then **Review
week** to see the full training week. A week at the edge of a month
contributes only the days inside that month to the chart.

**Personal records** shows the best rounds in one class, longest class
and longest run of consecutive training days. Each result is compared
with earlier history. **Milestones** lists firsts, every 25th logged
session, the yearly round target, belt changes and competition medals.
These views read existing records and save no new data.

## Training reports and CSV

Open **Progress → Training → Reports**. Pick the last 30 days, week to date, month to date, year to date or your own inclusive dates. The default comparison covers the same number of days immediately before the selected start. Choose **Custom dates** to compare different periods. The Gi filter applies to both sides. Sessions per 7 days helps compare ranges of different lengths.

**Export comparison CSV** downloads both periods and their differences. **Export sessions CSV** downloads the selected period only, oldest first. Notes are optional and off by default. Files include training data, so share them only with intended recipients. Both downloads are created locally. Keep using JSON backups for restoration.

## Training analytics

**Progress → Training** shows the last 12 Monday-start weeks. Choose Load,
Time or Rounds and select a bar to inspect that week. A week in progress
compares against the same weekdays last week. The four-week benchmark uses
the preceding four full weeks, including empty weeks.

Select Week, Year or All time for whole-class time, average duration, session
RPE, sparring share and Gi / No-Gi totals. Load sums class minutes × RPE.
Missing measurements are marked. The original Overview mat-hours series
remains unchanged.

**Progress → Calendar** brings sessions, training plans, competitions and
recovery together. Choose **Month** for the grid or **Agenda** for a list of
dates with activity. The filter applies to both views. **Today** returns to
the current date in the grid. Select a date or expand an agenda row to see
session details, scheduled classes, make-ups, results and check-ins.

Dots show Gi and No-Gi, the line shows average RPE, and small counts mark
multiple logged entries. An outlined trophy marks an event plan, a filled
trophy marks a result, and a heart marks a recovery check-in. Expand a plan
for tactics and checklist progress. Recovery notes stay collapsed until opened.

The calendar reads existing records. Plans never add attendance, and only
logged sessions affect training totals. Local event plans and check-ins
appear in the browser where you saved or restored them.

Everything is computed on this device. Phase 4 adds no columns, migrations,
background requests or stored settings. See [calculation rules](docs/stats.md).

## Technique development, competition and goals

- **Techniques → Development** compares the last two 30-day windows. Search by technique, filter by curriculum group or select Revisit for techniques absent from the latest window. Events shows tournament tags alongside practice frequency.
- **Progress → Competition** shows all years or one year. Expand a tournament to inspect matches and notes.
- **Progress → Goals** adds recurring weekly, monthly or yearly targets for sessions, rounds, training minutes or sessions tagged with a particular technique. Choose Gi, No-Gi or both. Editing or removing a target leaves the log, focus and streak rules intact.

Goals travel with settings in JSON backups and optional sync. No database migration is needed. Use the updated app on all devices before editing goals. Concurrent settings changes use the latest settings version as a whole.

## Home dashboard

**This week** tracks logged training through today. Tap the weekly target
to open Planner. A custom target applies only to that week. A zero target
shows a rest week. Streaks still use the standing goal.

**Today** lists classes in local time order. A matching training log marks
a slot as logged. Select a class to open Planner for its date. Once today's
classes are accounted for, the next scheduled class appears, even if it is
in another week. A plan alone never increases attendance.

**Upcoming events** shows the next two competition plans, including events
today, with countdowns and completed task counts. Open Preparation to see
all events or create a plan. Game plans and task descriptions stay off Home.
Upcoming events depend on the plans saved in this browser.

## Planning a training week

Open **Progress → Planner**, use the Home shortcut or select a date in Calendar. Choose **Plan session** to set a class name, local date and time, Gi or No-Gi and duration. Repeat weekly for up to 12 dates. Each occurrence can be moved or removed independently. Calendar uses an outlined square for an unmatched plan.

**Set target** changes the selected Monday–Sunday week only. The default follows the streak target. Zero marks a rest week. **Use default** clears an override. Recurring goals and streak rules stay unchanged.

**Log session** opens a draft for today or a past date. Check the details and record actual training before saving. The class name stays in Planner. A visible session with the same date, start time and format marks a plan as logged. Sessions at different times still count toward the weekly total. Editing or removing a plan leaves all logs intact.

Plans share settings sync and backups. Update each device before editing. Concurrent changes to settings use the latest settings version as a whole.

## Schedule adherence and make-ups

In **Progress → Planner**, review attendance for the selected week, the last 28 days or the last 84 days. Only plans with matching logs and missed dates enter the percentage. A diamond on Calendar marks a missed date. If you trained but forgot to log it, open that week and use **Log session**. A matching backdated entry updates adherence automatically.

**Reschedule** moves one upcoming session. For a missed date, it schedules a separate make-up and keeps the original miss visible. Review missed sessions to find earlier dates and their linked make-ups. Choosing an occupied start time leaves the plan unchanged. Removing a plan through Edit plan also removes that date from adherence calculations. The training log is independent.

## Weekly technique practice

Open **Techniques → Weekly plan**. Set a focus and choose one or more techniques from your tags. Each target is a number of repetitions for the Monday–Sunday week. The first technique is primary. **Use as Home focus** copies it and the focus title to the existing Home card for the current week. That card stays independent when the week changes.

**Record reps** sets daily totals through today. Enter the corrected total to fix a day, or clear it to remove the count. Tagged session counts update from your log separately. Recording reps adds no sessions, rounds or XP.

**Write review** saves what worked and what to try next. Navigate to an empty following week and choose **Copy last week’s targets** to reuse the focus and targets. Reps and reviews stay in their original week.

Plans and reviews travel in settings with backups and optional sync. Use updated versions across devices. Simultaneous settings edits resolve as a whole using the latest settings clock.

## Competition preparation

Go to **Progress → Competition → Preparation** and choose **Plan event**.
Enter a name and local event date. Add a venue, division and game plan for
your opening, top and bottom positions, and a fallback. Customize the starter
checklist, then check off tasks on the saved card.

Upcoming events appear nearest first. Event day stays in Upcoming until the
next local day. Past plans remain available under **Past**. **Reuse plan**
copies the strategy and resets each task for a new date. Editing or deleting
a plan leaves logged results alone. Log the competition separately after it ends.

Plans stay in this browser. Use **Home → Backup & recovery → Export JSON**
before changing devices or clearing site data. Keep this file private.

## Consistency, workload and recovery

Go to **Progress → Training → Recovery**. Choose today or an earlier date,
then rate sleep quality, energy and soreness from 1 to 5. Higher soreness
means more soreness. Add optional notes and use **Saved check-ins** to revisit
a day. Check-ins stay in this browser. Export JSON on Home before clearing
site data or changing devices.

The eight completed weeks show session counts against your current weekly
goal. This week is separate. Compare the last seven days through today with
the preceding seven days. Load sums minutes × intensity. Any missing
measurement hides that period's load and the change. Ratings average only
days you recorded. The table shows how many check-ins and sessions contributed.

## Training journal

Open **Progress → Training → Journal**. Choose a Monday–Sunday week to
review session and round totals, record wins and challenges, and set a focus
that appears the following week. Edit the same reflection as the week unfolds.

Add dated coaching feedback with a coach, technique and next step. Use **To try**
to find outstanding advice and **Mark applied** after practice. Search combines
words across fields and ignores case and accents. Clear **Selected week only**
to look across weeks.

Journal entries stay in this browser. Export JSON before changing devices,
clearing site data or using an older app version. Restoring a backup adds
missing entries and keeps your local reflection if both copies cover the same week.

## Backup and recovery

On Home, open **Backup & recovery** below recent sessions. Check local history,
the previous save, pending sync items and the last export requested in this
browser. Rollbook compares the current history with that export. It cannot
tell whether the download finished or whether you still have the file.

Use **Export JSON** to keep a private copy outside the browser. The file
includes competition notes, journal entries, event plans and recovery
check-ins in plain text. Clearing site data removes local recovery copies.
The previous save is a single rolling copy.

To verify a file, select it under **Import your Rollbook JSON**. No changes
are made during preview. New exports include a SHA-256 checksum when Web
Crypto is available. It can detect accidental changes. It does not authenticate
the file or encrypt your data. Only import your own trusted exports. Older
files, emergency exports and previous saves still receive structural checks.

Review the comparison before choosing **Confirm restore**.

- **Add** counts missing records. Deleted training records stay deleted.
- **Same** counts matching records. **Conflict** means the local record wins
  by ID, reflection week or check-in date. Expand **Review additions and
  conflicts** to inspect affected dates and titles.
- Preferences, goals and weekly plans restore on a fresh profile. Existing
  settings stay in place. Restored training records can sync. Device-only
  entries stay local. A sync change during review requires a fresh look at
  the counts. Another tab changing storage blocks the restore until reload.

If a save fails, export before closing the app. Check storage space and other
open tabs. Retry after freeing space. If another tab changed history, reload
after exporting and import the exported file to recover missing entries.

If startup stops at recovery, download the original first. Retry if browser
storage was unavailable. Otherwise restore from a known good backup. Rollbook
archives the unreadable original before replacing it and pauses sync until
recovery succeeds. An existing different archive blocks a second replacement.

## Remote sync (Supabase, optional)

Rollbook keeps each change and its pending work together on this device.
With sync configured, it checks the server on launch, reconnect, foreground
and after a short pause in editing. It reads all pages before uploading
missing or newer records. Focus, tags and settings merge independently.

Home shows the pending count, offline status and any incomplete sync.
Retries start after two seconds and back off to five minutes. Use **Retry now**
after fixing a connection or table issue. A missing competitions or promotions
table leaves its records queued. A local save failure pauses sync.

The Phase 3 schema addendum above is required for logging. See [the protocol](docs/sync.md).

- Schema: [supabase-schema.sql](supabase-schema.sql) (run once in the SQL editor).
  On an existing project, run each delimited addendum section at the bottom
  you haven't run yet — all are idempotent. The "Session start time" ALTER is
  **required** for builds with the When picker, the "Competition placement
  + technique tags" ALTER for builds with the goals feature, the "Whole-session
  duration + RPE" ALTER for builds deployed from September 2026, the
  "Specific (positional) rounds" ALTER for builds from October 2026, the
  "Specific-training formats" ALTER (spec_closed / spec_mount / spec_open)
  for builds from mid-October 2026, and the "More specific-training formats"
  ALTER (spec_side / spec_back / spec_turtle) for builds with the side
  control / back control / turtle steppers: until the applicable section
  runs, pushes to that table 400 and sync shows an error (data stays safe
  locally).
  A missing competitions or promotions table is merely tolerated (comps and
  belt rank events stay local until it exists — so the "Belt promotions"
  section may run before or after deploying) — the tolerance covers the whole
  table, not a missing column.
  Sessions, competitions, and promotions land in plain Postgres tables —
  query them from the dashboard or psql:
  `select tag, count(*) from sessions, unnest(tags) tag group by 1;`
- Merges are last-write-wins by `updatedAt`; remote is never authoritative
  for deletions, and the anon role cannot DELETE at all.
- Demo data (`window.rollbook.seed()`) never syncs; `clear()` resets local
  only — the next launch re-imports your real history from the database.
- No login yet (single hardcoded user). The schema is shaped so adding real
  auth later is a policy swap — see the notes at the bottom of the SQL file.

## How the numbers are computed (`src/stats.ts`, `src/xp.ts`)

Everything on screen derives from the stored history — pure functions, all
parameterized by a local-date `todayIso` and covered by tests:

- **Weeks are Monday–Sunday**, in the device's timezone. Local date math
  only; no UTC (`toISOString`) anywhere — an evening session must land on
  that local day.
- **Rounds** count free sparring and positional ("specific") rounds
  together — the week hero and bars, the 12-week volume chart, year totals,
  and the 250-round milestone all use that combined number; specific rounds
  also get their own weekly card on Home.
- **Mat hours** = `(free rolls + specific rounds) × round length` (sparring
  time). The quick-log flow also captures whole-session minutes separately;
  mat hours deliberately remain the narrower, comparable sparring-time measure.
- **Streaks** = consecutive weeks meeting a rule, plus the current week once
  it qualifies (an unfinished week never breaks a streak). Three flame rows
  on Progress: ≥ `weeklyGoal` sessions a week, at least one gi and one no-gi
  session in the same week, and a session tagged the focus tag each week.
  Each row also shows a muted "best ×N" — the longest run anywhere in
  history — but only when it beats the current one.
- **XP and levels** (`src/xp.ts`) are derived the same way — recomputed from
  history, nothing stored. A session earns `20 + 5 × rounds`; a competition
  `150 + 40 × match + 60 × win` plus a podium bonus (200/350/600). The
  character level on Home runs on linearly growing level costs
  (100, 150, 200, …); the Experience section on Progress shows XP today /
  this year / best day / average per day plus a year sparkline.
- **Characteristics** are six lifelong attributes — passing, guard
  retention, takedowns (gi), wrestling (no-gi), leg locks, top control /
  pinning —
  that level up (on a faster 50/25 curve) from a flat 25 XP per session or
  60 per competition whose tags touch them. Typed specific rounds count
  too: the 2+2 swap formats work both sides, so guard-format rounds
  (closed or open) feed both passing and guard retention, and mount, side
  control, back control and turtle rounds feed top control / pinning (the
  escaping side earns nothing). Flat per entry, so tagging one session ten ways
  doesn't grind — and a session qualifying via both a tag and specific work
  still counts once; the standing group splits by the session's gi flag, and
  escapes deliberately don't count as top control. The set is fixed by
  design; only the matching may grow.
- **Belt rank** (`src/belts.ts`) is the exception to "nothing stored": a
  promotion is awarded, not computed, so each one is saved as a dated rank
  event (white → blue → purple → brown with 0–4 stripes, then black with
  0–6 degrees). The current rank is simply the latest event; a correction is
  just a newer event, so history is never edited. Rank feeds no stat or XP.
- **Technique counts** use a 30-day window ending today. **Focus progress**
  = share of the current Monday-start week's sessions tagged with the
  focus's linked tag ("Focus this week"). Submission counting was retired
  from the UI in October 2026 — historical tallies still show, condensed, on
  old session rows.
- **Milestones** are the season goals: a medal at AJP World Pro Ams (the
  earliest competition titled "AJP…" with a podium placement — non-AJP
  medals don't count), open guard played in competition (the earliest
  competition tagged with an open-guard-family tag; closed and half guard
  deliberately excluded), and 250 rounds in the calendar year with a linear
  pace projection month.

- **Competitions never touch training stats**: they interleave with sessions
  on the Sessions screen and Home's recent list, and their placement/tags
  feed the two competition milestones above — but streak, mat hours, and
  rounds come from sessions only. XP is the deliberate exception: it is
  gamification, not a training stat, so competitions earn XP too.

Settings `weeklyGoal` (default 2) and `showMilestones` are stored under the
`rollbook:v1` localStorage key; there is deliberately no settings UI (per
the handoff — they were tweakable props in the prototype).

## Tag vocabulary and hierarchy

Technique tags hang from a two-level map of the game — Standing & takedowns →
Guard → Guard passing → Top control → Escapes & defense → Leg locks, with
sub-groups where the tags cluster (Wrestling / Judo; Closed / Open / Half guard;
Pressure / Dynamic passing / Opening closed guard; Side control / Mount & knee
on belly / Back & turtle; Turtle defense) — everywhere they appear: the Log chips and the focus-tag picker
follow that order, the Techniques tag cloud shows the labelled branches and
sub-groups, and the skill tree nests them with per-node progress. The owner's
own game map (October 2026) replaced the Gracie Barra position-theme ordering
the app started with. Every tag also has one canonical spelling with aliases
(`Closed guard`, `Single leg X` for `SLX`, …): spellings are folded at the
boundaries — when local data loads, on every pull, and on save — never by
migrating stored rows. The vocabulary lives in `src/curriculum.ts` (exact
names, case-insensitive; unknown tags keep their spelling and fall into a
trailing "Other" group).

## Deviations from the handoff (deliberate)

The prototype's hardcoded numbers are internally inconsistent (hero says 14
rounds while its own bars sum to 18; dates don't match the real 2026
calendar). This app derives every value from data — layout and styling are
what's faithful, not the sample numbers.

Additions the design didn't draw but its "real-app additions" require,
styled in-system:

- **Gi / No-Gi chips** on the Log screen (sessions need a type; mirrors the
  Sessions filter chips).
- **Focus-goal editing**: pencil toggle on the focus card opens an inline
  panel (title input + linked-tag picker).
- **“+ Add” chip** in the Log technique wrap to append custom tags
  (case-insensitive dedupe; commits on Enter or blur).
- **Competition logging**: the Log screen's Training / Competition chips
  switch to a comp form (event name, cardio 1–5, podium placement chips,
  per-match outcome/points/submission editors, a tap-to-tag technique wrap,
  what worked / what didn't) — all styled in-system.
- Auto-titles at save time: Morning/Afternoon/Evening class on weekdays,
  Open mat on weekends. Empty states are quiet neutral-500 hints.
- **"When" picker** on the Log form: Now, the scheduled class slots
  (7:30 PM no-gi / 8:30 PM gi), or a free time input. A picked time resolves
  to its most recent occurrence — an evening class logged the next morning
  lands on the right day with the right title — and is stored on the session
  ('HH:MM', shown in history rows).
- **Session load card**: a 15-minute whole-class duration stepper and 1–5
  session-RPE chips. Both reset to 60 minutes / RPE 3 after each save so a
  previous class's per-session facts cannot silently carry forward.
- **Specific rounds** (October 2026): compact steppers in the Rounds card
  log positional-sparring rounds beside free rolls — one labeled row per
  format of the gym's 2+2-minute swap rounds (closed guard, open guard,
  side control, mount, back control, turtle; each side plays both roles),
  all rendered from the one list in `src/specific.ts`; every round stat
  counts the specific total together with free rolls. The prototype's
  Submissions card was retired at the same time — old sessions keep and
  display their historical sub tallies, and pre-format sessions show an
  untyped specific total.
- **XP, levels & characteristics** (October 2026): a character-level row on
  Home and an Experience section on Progress (XP stat tiles + a year
  sparkline), plus six lifelong characteristics as level cards — all pure
  derivations from the logged history, styled in-system (thin accent
  progress lines, no big fills). See "How the numbers are computed" below.
- **Belt rank** (October 2026): a belt card at the top of Progress → Levels
  (current rank, since when, the rank history), a Promote button with an
  inline confirm, an Undo promotion button for mis-taps, and a pencil panel
  for first setup or backdated history (a day that already has an entry is
  replaced; future dates are refused); a small belt glyph joins Home's level
  row. Belt
  colors are the one deliberate departure from the palette, drawn only at
  glyph size.

## Code map

```
src/
  nocturne.css   design tokens (copied from the handoff, fonts self-hosted)
  app.css        all component styles, translated 1:1 from the prototype
  types.ts       Session / Competition / Promotion / AppData / form models
  dates.ts       local-date + Monday-week helpers, formatting, auto-titles
  stats.ts       every derived stat + the history feed (tested in stats.test.ts)
  xp.ts          XP formulas, levels, six lifelong characteristics (xp.test.ts)
  belts.ts       belt ladder + current rank from promotion events (belts.test.ts)
  specific.ts    the six 2+2 swap-round formats, one list (specific.test.ts)
  curriculum.ts  tag vocabulary: canonical names + aliases, the two-level hierarchy, ordering
  tree.ts        the derived skill tree (branches › sub-groups › tags) (tree.test.ts)
  store.ts       localStorage persistence (rollbook:v1)
  historyCodec.ts  Defaults and legacy history normalization
  sync.ts        Paginated reads and public sync exports
  syncRows.ts    PostgREST row mapping
  reconcile.ts   History merge rules
  preferences.ts Independent focus, tag and settings clocks
  outbox.ts      Durable work list, upload plan and conditional writes
  syncRunner.ts  Serialized cycles, acknowledgements and retries (useSync.ts binds React)
  demo.ts        deterministic demo seed, anchored to "today"
  App.tsx        tab/UI state, active history, window.rollbook helpers
  logging.ts     session and competition corrections, duplication and undo
  useLogbook.ts  drafts, templates and save actions
  components/    TabBar, Chip, Stepper, SessionRow, CompRow, FocusCard,
                 BeltGlyph, BeltCard
  screens/       Home, Sessions, Log, Techniques, Progress
public/
  sw.js          network-first SW; build injects the precache list
  manifest.webmanifest, icons/
scripts/
  make-icons.mjs, sw-precache.mjs
```
