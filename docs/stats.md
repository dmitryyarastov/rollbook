# Stats

Derived numbers on screen come from `src/stats.ts` and `src/training.ts` — plus `src/xp.ts`, the XP/gamification layer documented at the bottom of this file, which builds on stats, `src/belts.ts`, the belt-rank readouts derived from stored rank events, and `src/tree.ts`, the skill tree (the last section before the coupling table). Every function is pure and side-effect-free; anything time-dependent takes `todayIso` (a local `yyyy-mm-dd` string) as an explicit parameter. Date arithmetic comes from `src/dates.ts` (local-parts only; `toISOString()`/UTC APIs are banned for calendar dates — see [architecture.md](architecture.md)). Weeks are Monday–Sunday everywhere.

## Contracts that hold across the whole module

- **No stats function reads the clock.** The `todayIso` every stat consumes comes from one place: `src/App.tsx — useTodayIso`, which produces it from `toIso(new Date())` and refreshes it on a 60-second interval (so the app rolls over midnight without a reload). (One other render-path clock exists — `src/screens/Log.tsx — WhenCard` reads `new Date()` on a 30-second interval for its today/yesterday caption — but it never feeds stats.) `yearMilestone` constructs a `Date` from parts for pace projection, but never reads "now". This is what makes `src/stats.test.ts` timezone- and clock-proof: every test passes a fixed `todayIso`.
- **One definition of "a round": `sessionRounds(s) = s.rolls + s.specific`.** Free-sparring rolls and positional ("specific") sparring rounds count together in every round-based stat — `sessionMinutes`, `weekSummary` (total and bars), `volume12w`, `yearTotals`, `yearMilestone`, and the SessionRow right-slot number all go through `sessionRounds`. The `specific` sum is additionally exposed on its own (the Home "Specific · week" card). `sessionRounds` reads the stored `specific` **total** only — the typed six-format breakdown (`specClosed`/`specOpen`/`specSide`/`specMount`/`specBack`/`specTurtle`) never additionally feeds a round stat (app-written rows keep `specific === specBreakdownSum(row)`, `src/specific.ts`, see [data-model.md](data-model.md); the breakdown's one stats consumer is the `matchesSpecific` predicates in `src/xp.ts` below). Never reach for `s.rolls` directly in a round aggregate.
- **Competitions cannot move training aggregates — enforced at the type level.** Every aggregate (`weekSummary`, the `weeklyStreak` family, `tagCounts30d`, `focusProgress`, `volume12w`, `yearTotals`, `yearMilestone`) takes `Session[]` only. `Competition` appears only in deliberate, bounded exports: `historyFeed`, whose output is a tagged `HistoryEntry` union used purely for rendering the interleaved history list, and the goal milestones `medalMilestone` / `openGuardMilestone` — which read competition `placement`/`tags` as goal evidence — plus the `milestones` wrapper that threads them. A comp can still never move streak/hours/rounds even by accident. Keep this: never widen a training-aggregate signature to accept `Competition`.
- **Mat hours are a deliberate lower bound.** `sessionMinutes = sessionRounds(s) * s.roundMin`; `sessionHours` divides by 60. Only logged sparring rounds (free + specific) count — warm-ups, drilling, and technique time are excluded on purpose. UI labels ("mat hours" in `src/screens/Home.tsx`, "Mat hours · year" in `src/screens/Progress.tsx`) accept this undercount; do not "fix" it by folding in the separate whole-session `durationMin`, which deliberately stays an independent load measure.
- **30-day windows are inclusive of both ends**: `last30d` filters `date >= addDays(todayIso, -29) && date <= todayIso` — exactly 30 calendar days ending today. Tested boundary: day −29 in, day −30 out.
- **All sorts are non-mutating** (spread-copy before `.sort`).

## Filtered history

`historySearch.ts` indexes the existing newest-first feed locally. All search words must appear as literal substrings in the same entry, ignoring case and accents. The technique selector matches a whole canonical tag. Date endpoints are inclusive local dates. Last 30 days starts 29 days before today.

Free and positional filters each require at least one corresponding round. A mixed session can match either. Technique only means zero total rounds. Every matching session contributes all its rounds, including positional rounds. Duration and load use recorded measurements only and show coverage. A selected match outcome requires at least one such match at an event. Win rate includes all matches, including draws, at matching events. Deleted rows are omitted from all summaries.

## Date comparison reports

`buildReport` in `src/reports.ts` takes two inclusive local date ranges and a shared format filter. Both ranges must end by today. Deleted sessions, scheduled classes and competitions are excluded. A day shared by the two ranges contributes independently to each. The default comparison ends one day before the selected range and has the same number of calendar days, including rest days.

Training days count distinct session dates. Sessions per seven days equals seven times the session count divided by calendar days. Other totals reuse `trainingSummary`. Change is selected minus comparison. Missing measurements suppress changes for the affected metrics. Counts of recorded duration, intensity and load accompany the CSV summary. Averages without observations are blank. Class and sparring time use minutes.

Session CSV rows cover only the selected period. Files use UTF-8 with a byte order mark, CRLF records, quoted text, doubled quotes and up to four decimal places for numeric fields. Text that could be interpreted as a formula is prefixed with an apostrophe. Notes require an explicit selection.

## Training analytics and calendar

`src/training.ts` reads local dates. It excludes deleted entries and dates
after the supplied reporting day. No function writes to storage. Only the
calendar accepts competitions, for display and event counts.

- **Load** sums `durationMin × intensity` per session, including classes without
  sparring. Training minutes and average class length use sessions with
  duration. Average RPE uses the arithmetic mean of rated classes. This differs
  from the rounds-weighted heat on the Overview volume chart.
- **Time breakdown** sums free rolls × logged round length and typed specific
  rounds × 4 minutes per 2+2 swap. Unclassified positional rounds retain their
  original length. Cap the typed count at the stored specific total. This
  estimate leaves the established mat-hours series and XP untouched.
- **Sparring share** divides sparring minutes in timed classes by the same
  classes' training minutes. Hide the percentage if any paired session has
  more sparring than total time, or if no duration is available.
- **Missing data** gives an unknown total when no class has the measurement.
  Partial totals include recorded values with coverage counts. Empty weeks
  contribute zero. Omit percent changes against a zero baseline or incomplete
  measurements. Rounds are independent of duration and RPE.
- **Trends** show 12 Monday-start weeks. Compare through the same weekday in
  the prior week and average the four full weeks before the selected week.
  Withhold the baseline if those four weeks lack required measurements.
- **Calendar** uses local month boundaries, Monday-first alignment and one
  active training day per distinct date. Day details reuse history rows.
  The grid and agenda share `calendarAgenda` in `src/calendarAgenda.ts`.
  Session and competition rows exclude deleted and future records. Only
  sessions count towards training days, rounds, load and average RPE.
  The small count includes logged sessions and results, never plans or check-ins.
  Planner matching always uses the full active log, even in Training plans
  mode. Logged, missed and scheduled counts refer to slots. Make-up dates
  remain linked across month boundaries. Event plans include future dates
  and stay separate from results even on the same day. Recovery includes
  check-ins through today. Filters and navigation are transient.

Tests are in `src/training.test.ts` and `src/calendarAgenda.test.ts`.

## Technique development and competition

Development counts one appearance per canonical tag per session and one per curriculum group per session, even when several tags share that group. Recent includes today and 29 preceding local dates. Revisit requires prior practice and no recent practice. The preceding window covers days 30–59 ago. Event counts are separate and cannot identify which technique decided a match.

Competition results use visible events through today. Wins divide by all recorded matches including draws. Submission wins require a nonblank submission on a win and divide by wins. Points and signed differential average over matches. Missing denominators display a dash. Medals count placements per event and cardio omits unrated events. Repeated words count distinct event notes separately for each prompt, ignoring common words and showing up to six terms repeated across events.

## Weekly planner

The planner in `src/planning.ts` derives completion from visible sessions through today with a matching local date, time and format. Starts are unique within the plan. Removing or moving a log recalculates matching. Planned duration never contributes to recorded time, load, streaks, XP or goals.

The weekly target counts all visible sessions in the selected Monday–Sunday window through today, whether scheduled or spontaneous. A Monday override of zero represents a rest week. The number still to schedule subtracts both completed sessions and unmatched plans dated today or later, floored at zero. Earlier unmatched dates remain available for backdated logging.

## Schedule adherence

A visible, exact local date/time/format match counts once per scheduled occurrence. Unmatched plans before today are missed. Today remains open until the next local date, unless already matched. Adherence divides matched plans by matched plus missed plans and displays a dash for no resolved dates. Extra logs and weekly targets have no effect. The 28- and 84-day windows include today and compare with the immediately preceding equal-length window.

Rescheduling a missed slot creates a new slot with an optional `makeupFor` original ID inside the existing planner settings. An original has at most one direct make-up, on a strictly later date. A missed make-up can have its own replacement. Each date counts independently. Removing the original detaches its make-up. Backdating, correcting or deleting a log recalculates the match without altering a plan.

## Weekly technique practice

`drillProgress` sums daily rep totals for each canonical technique through today. The weekly drill-day count is the union of dates with reps. Target completion is counted per technique, so extra reps cannot finish another target. Bars stop at 100% and totals remain uncapped. The comparison uses the same technique in the immediately preceding calendar week, with no comparison when that target was absent.

Tagged sessions count once per technique per visible session within the selected week through today. Competitions, removed sessions and future logs are excluded. Reps do not generate sessions or affect XP, streaks, planner adherence or existing goals.

## Weekly review

The review shows the full Monday–Sunday plan. Logged counts stop at the
earlier of Sunday and today, with a dash for future days. A date with
multiple sessions counts as one training day. Schedule adherence follows
Planner. Each matched slot accounts for one logged session. Remaining
sessions still count toward the weekly target.

Class time sums known durations and shows coverage when incomplete. Load
requires both duration and intensity for every session. Technique counts
fold aliases within each training session. Drill targets use `drillProgress`.
Sleep quality, energy and soreness average only the days with a check-in.
Coverage divides recorded days by elapsed days in that week, including
today. The reflection indicator checks the selected Monday's journal entry.

## Monthly and yearly reviews

`reviewWindow` uses local calendar dates. Completed months and years
use the full preceding calendar period. While a period is in progress
the comparison ends on the corresponding date, clipped to the last
valid day of that month. February 29 compares through February 28 in
a non-leap year. Empty intervals count as zero. Monthly charts split at
Mondays and yearly charts split on the first of the month. Both stop at
the review cutoff.

Only visible sessions contribute to training totals and records. Time
requires a duration for every session, and load requires both duration
and RPE for every session. Missing values suppress the affected change.
Record comparisons consider all earlier dates. Ties retain their earliest
date. A first observation has no earlier best. Consecutive days count
each date once and can continue across a period boundary. The date shown
is the last day of the run.

Milestones use the first logged session, every 25th lifetime session,
the date the annual round target was reached, effective rank changes,
the first logged competition, the first tournament tagged with an
open-guard technique and each podium finish. They respect the existing
milestone visibility setting. A corrected or removed entry changes these
derived results without storing new events.

## Recurring goals

Goal progress uses visible sessions through today, filtered by format. The current Monday week, calendar month or year includes earlier logs in the same period. The comparison covers the entire previous period under the same rule. Minutes exclude and flag unknown durations. Rounds combine free and positional sparring. A technique counts once per tagged session. Progress bars stop at 100% while totals can exceed the target. No progress counters are stored.

## Function reference

### `sessionRounds(s)`, `sessionMinutes(s)`, `sessionHours(s)`
`sessionRounds = rolls + specific` — the shared combined-rounds definition (contract above). `sessionMinutes` is `sessionRounds(s) * roundMin`; `sessionHours` is that over 60. `RoundMin` is the triple-declared whitelist `4|5|6|8` (`src/types.ts`, `src/sync.ts` pull sanitizer, `supabase-schema.sql` check — see [data-model.md](data-model.md)); changing it changes hours math here.

### `formatHours(h)`
Rendering rule from the design handoff: below 10, one decimal (`Math.round(h*10)/10` then `toString()`, so `3.0` renders `"3"` not `"3.0"`); at 10 and above, rounded integer. The branch tests the raw value, so 9.96 still renders `"10"` via the decimal branch. Used by Home (week hours) and Progress (year hours).

### `sortByDateDesc(sessions)`
Date desc, then `createdAt` desc within a date. Module-private `sortByDateAsc` is the mirror, used by the `yearMilestone` crossing scan (the competition milestones have their own generic `byDateAsc` over `{ date }`).

### `historyFeed(sessions, competitions)` → `HistoryEntry[]`
Interleaves both kinds newest-first: date desc, then `createdAt` desc, then — only on an **exact** date+createdAt tie — competition before session. Rationale: the comp is the headline event of the day, and the rule makes tests deterministic. The `kind` tiebreak never fires unless both earlier comparisons are 0. Consumers: `src/screens/Sessions.tsx` (full feed, gi-filtered), `src/screens/Home.tsx` (top 3).

### `last30d(sessions, todayIso)`
The shared 30-day inclusive window (semantics above). `tagCounts30d` is its only remaining delegate (`focusProgress` moved to the current week, 2026-10; `subs30d` was removed outright) — change the window here and the technique counts plus the "last 30 days" copy in Techniques' subtitle move together.

### `weekSummary(sessions, todayIso)`
Current Monday–Sunday week: `rounds` (combined `sessionRounds` sum), `specific` (positional rounds alone — the Home "Specific · week" card), `hours` (`sessionHours` sum), session count, and `bars` — seven `{day, rounds, gi, rpe}` entries Mon..Sun with display letters `M T W T F S S` (letters repeat; renderers must key by index, not letter); `gi` is the gi share of that day's `rounds` (no-gi = `rounds − gi`), which the Home `SplitBar`s stack, and `rpe` is the day's **rounds-weighted mean RPE** over the sessions that logged one (module-private `meanRpe`: Σ rounds·intensity ÷ Σ rounds across RPE-bearing sessions; `null` when none logged one, or when those sessions carried no rounds to weight) — the chart's heat cap. Future days of the week are naturally zero.

### `weeklyStreak(sessions, todayIso, qualifies)` → `{ weeks, sinceIso }`
The generalized week-walk behind every flame row on the Progress screen: buckets sessions by Monday (module-private `sessionsByWeek`), then counts consecutive weeks whose session list satisfies `qualifies`, walking back from the current Monday. The current week counts as soon as it qualifies, and an **unfinished current week never breaks the streak** — if it doesn't qualify yet, counting simply starts from last week. Contiguity is strict: current week qualifying but last week failing gives `weeks = 1`. `sinceIso` is the Monday of the earliest week in the streak, `null` when `weeks = 0`. The three exports below are thin `qualifies` wrappers over it — new streak flavors should be too.

### `bestWeeklyStreak(sessions, todayIso, qualifies)` → `number`
The longest qualifying run across **all** history — the muted "best ×N" marker on the Progress flame rows ([design-system.md](design-system.md)), rendered only when it exceeds the live streak. Same Monday bucketing (`sessionsByWeek`) as `weeklyStreak`, but instead of walking back from today it walks **forward** from the earliest logged week through the current week, tracking the maximum consecutive-qualifying count. The bound matters: the walk is `earliest logged Monday .. mondayOf(todayIso)` inclusive, so a qualifying current week extends the tail run, while a not-yet-qualifying current week merely ends the tail run — it can never lower the recorded best. `0` with no sessions. Progress passes the same three predicates as the live flames, rebuilt inline (`trains`/`mixes`/`focuses` in `src/screens/Progress.tsx`) since the `weeklyStreak` wrappers don't export theirs.

### `streak(sessions, goal, todayIso)`
The original **display** streak: `weeklyStreak` with `week.length >= goal`. `goal` is `Settings.weeklyGoal` threaded from callers (Home, Progress).

### `giNoGiStreak(sessions, todayIso)`
`weeklyStreak` with "at least one gi AND one no-gi session in the week".

### `focusStreak(sessions, focusTag, todayIso)`
`weeklyStreak` with "at least one session tagged `focusTag`" (exact membership via `s.tags.includes`, same matching as `focusProgress`). An empty `focusTag` short-circuits to `{ weeks: 0, sinceIso: null }` — no focus goal set. Progress renders all three as `.frow` flame rows ([design-system.md](design-system.md)): `streak(goal)`, `giNoGiStreak`, `focusStreak(data.focus.tag)`.

### `tagCounts30d(sessions, todayIso)`
Per-tag session counts over `last30d`, sorted count desc then `localeCompare` name asc. Counts one per occurrence in `s.tags`; session tag arrays are deduplicated at form level, so this equals sessions-containing-tag. Feeds the Techniques cloud.

### `withSessionTags(tagList, sessions)`
Master tag list plus any tag referenced by a session but absent from the list, appended after the master order in session-iteration order. **Rationale (blob sync):** `tagList` lives in the app_state blob under a single `stateUpdatedAt` LWW clock ([sync.md](sync.md)); a racing list edit on another device can wholesale replace the list and drop a tag that logged sessions still reference. This function guarantees a tag you've logged with stays visible and toggleable regardless. Returns the **same reference** when nothing is missing (pinned by a test). All three consumers (`src/App.tsx — logTagList`, Techniques sections, and `src/tree.ts — skillTree` via Techniques' memo) call it *inside* `useMemo`s keyed on `data.tagList`/`data.sessions`, so nothing currently depends on that identity — it makes the output safe to use as a dep later. Output is then ordered/grouped by [curriculum.md](curriculum.md) logic (`orderTagsByCurriculum` / `groupTagsByCurriculum`), which sends unknown tags to a trailing Other group.

### `focusProgress(sessions, focusTag, todayIso)` → `{ pct, tagged, total }`
Share of the **current week's** sessions carrying `focusTag` — the pool is `mondayOf(todayIso) <= date <= todayIso` (weekly since 2026-10; it was a 30-day window before, hence the FocusCard's "Focus this week" copy). Empty `focusTag` short-circuits to an empty pool → `{0, 0, 0}`; so does a week with no sessions yet. `pct` is `Math.round(100 * tagged / total)`, 0 when the pool is empty. Note the asymmetry with `focusStreak`, which stays a Monday-week walk over all history.

### `volume12wSplit(sessions, todayIso)` → `VolumeWeek[]` / `volume12w(sessions, todayIso)` → `number[]`
Twelve Monday-start weeks ending with the current one, oldest first. `volume12wSplit` returns `{ rounds, gi, rpe }` per week — combined `sessionRounds`, the gi share of them (no-gi = `rounds − gi`), and the week's rounds-weighted mean RPE (same `meanRpe` rule as `weekSummary`, `null` without one) — and feeds the Progress stacked bars and their heat caps; `volume12w` is the same series reduced to `rounds` (kept for the tests and any caller that only needs totals). Both are the same single pass; neither reads the clock.

### `yearTotals(sessions, todayIso)`
Hours and combined rounds for sessions whose `date` starts with the current year string (the returned field is still named `rolls`, but it sums `sessionRounds`).

## Milestones

`milestones(sessions, competitions, todayIso)` returns `[medalMilestone, openGuardMilestone, yearMilestone]` in the order Progress renders them. Each returns `{ achieved, title, sub }`. The first two are the season's competition goals and take `Competition[]` only — the deliberate exception to the `Session[]`-only rule (contract above); `yearMilestone` takes `Session[]` only. The year target is the module constant `YEAR_TARGET = 250`, recalibrated 2026-08-30 from live pace (~11.2 rolls/week with 17.6 weeks left projected ~237–251 by Dec 31; the original 500 needed a fantasy ~28/week — the rationale comment sits on the constant). `title`/`sub` interpolate the constant, so on-screen copy follows a constant change automatically — the milestone tests are what hard-code the rendered numbers.

### `medalMilestone(competitions)`
Goal: podium at AJP World Pro Amateurs. Achieved by the **earliest** competition (date-asc via `byDateAsc`) whose title matches `/ajp/i` AND whose `placement !== 'none'` — a medal at a non-AJP comp shows on its own history row but does not complete this goal. Achieved → `"{Bronze|Silver|Gold} at {title} — {fmtShort(date)}"` (labels from the module's `PLACEMENT_LABEL`). Not achieved → `"No AJP podium yet"`.

### `openGuardMilestone(competitions)`
Goal: play open guard in competition. Achieved by the **earliest** competition carrying any open-guard-family tag — `c.tags.find(isOpenGuardTag)` against the `OPEN_GUARD_TAGS` whitelist in src/curriculum.ts (closed and half guard deliberately excluded; see [curriculum.md](curriculum.md)). Achieved → `"{tag} at {title} — {fmtShort(date)}"`, with the tag in the comp's own spelling. Not achieved → `"Play it, then tag it on the comp entry"`.

### `yearMilestone`
250 rounds in the calendar year (combined — the scan accumulates `sessionRounds`). Ascending scan; achieved at the session whose rounds cross the target (`sub: "Hit {date}"`). Not achieved → `"{cum} / 250"`, plus, when `cum > 0`, a linear pace projection: `crossingDoy = ceil(dayOfYear(todayIso) * 250 / cum)`; if ≤ 365 the sub appends `" — on pace for {monthFull}"` where the month comes from `new Date(year, 0, crossingDoy)` (local day-overflow arithmetic, no clock read). Projections past day 365 render no pace clause (a Dec-31 landing in a leap year, doy 366, is also suppressed — accepted simplification; you're barely on pace anyway).

## XP (`src/xp.ts`)

The gamification layer — character level, daily XP, and the six lifelong characteristics — lives in its own module, `src/xp.ts`. Everything in it is a **pure derivation from logged history** (sessions + competitions): nothing stored, nothing synced, nothing to migrate. The formulas are arbitrary by nature, so they are pinned by `src/xp.test.ts` and must be changed deliberately, never casually — a formula change silently recomputes every level across the whole journey. The module keeps the stats purity rules: no clock reads (`yearXp` takes `todayIso`), local date parts only. Imports point one way — `src/xp.ts` imports `sessionRounds` from `src/stats.ts` and `groupOfTag` from `src/curriculum.ts` ([curriculum.md](curriculum.md)); neither imports back, so there are no cycles. Unlike the training aggregates, XP **deliberately** reads `Competition[]` — it is a motivation layer, not a training stat, and that competition-awareness must stay confined to this module (never widen a `src/stats.ts` aggregate signature for it; the type-level contract above stands).

### `sessionXp(s)` / `compXp(c)` / `totalXp(sessions, competitions)`
`sessionXp = 20 + 5 × sessionRounds(s)` — base attendance plus combined rounds (a 2-round class = 30). `compXp = 150 + 40 × matches + 60 × wins + medal bonus`, where the bonus is the module `MEDAL_XP` map keyed by the `Placement` union (`none` 0 / `bronze` 200 / `silver` 350 / `gold` 600 — a new placement value must extend the map). `totalXp` sums both kinds over all history.

### `levelFromXp(xp, base, step)` → `{ level, into, need }`
Linearly growing level costs: clearing level n costs `base + step·(n−1)`. `into` is the XP accumulated inside the current level and `need` the cost to clear it — the pair drives every thin progress bar. Negative input clamps to level 1 at 0. `characterLevel` is the 100/50 curve (the Home header level, fed by `totalXp`); `characteristicLevel` is 50/25 — cheaper early levels keep the attributes feeling alive at flat-grant rates — and is exported (since 2026-10-23, with `SESSION_CHAR_XP`/`COMP_CHAR_XP`) so the skill tree in `src/tree.ts` levels its nodes on the same curve.

### `yearXp(sessions, competitions, todayIso)` → `{ byDay, today, year, bestDay, avgPerDay }`
Per-day XP buckets for `todayIso`'s calendar year — `byDay` has 365/366 entries (leap-year aware: the length is derived from `dayIndex` of Dec 31). `dayIndex` builds both dates from **local parts** (`new Date(y, m−1, d)`) and `Math.round`s the ms difference, so DST's 23/25-hour days cannot skew an index. Tile fields: `today` (today's bucket), `year` (total), `bestDay` (max bucket), `avgPerDay` = year total ÷ days elapsed through today, rounded (`0` before any XP). Feeds the Progress "Experience" tiles and the year sparkline.

### `characteristics(sessions, competitions)` → `CharacteristicState[]`
`CHARACTERISTICS` is the **lifelong attribute set** chosen by the owner as the axes he wants to upgrade across his whole BJJ journey — an RPG character sheet, not a tag cloud. The SET changes only by his call: separate side-control / back-control / turtle attributes were added and rolled back the same day (2026-10-20) — all pinning work stays the one `top-control` attribute, labelled **"Top control / Pinning"**. Tag matchers may grow freely. Tag matchers (each takes `(tag, gi)`):

| id | Matches |
|---|---|
| `passing` | `groupOfTag(tag) === 'passing'` — the Guard passing branch |
| `retention` | exact-tag whitelist `RETENTION_TAGS` (guard retention / retention / guard recovery / granby roll / granby), trim+lowercase normalized |
| `takedowns-gi` | the `standing` branch (Standing & takedowns), **gi sessions only** |
| `wrestling-nogi` | the `standing` branch, **no-gi only** (the one matcher pair that reads the entry's `gi` flag) |
| `leglocks` | `groupOfTag(tag) === 'legs'` — the Leg locks branch |
| `top-control` | explicit whitelist `TOP_CONTROL_TAGS` — pins, back control, and the front-headlock family worked **from top**; escapes, guard recovery, and bottom-side attacks like the buggy choke are deliberately absent (bottom work — since 2026-10-28 they also live in the tree's Escapes & defense branch, Panda and Turtle defense in its Turtle defense sub-group, but the whitelist, not the branch, is what this matcher reads) |

The owner's 2026-10-28 game-map top level ([curriculum.md](curriculum.md)) kept the `standing`, `passing` and `legs` branch ids and their exact membership, and the two whitelists match normalized spellings that every renamed tag still produces (`Side control` → `side control`, …), so **no characteristic level moved** in that change. `groupOfTag` is the branch of a tag's place (a sub-group's parent), so the matchers never see sub-groups.


**Typed specific rounds also feed characteristics** — a `Characteristic` may carry an optional `matchesSpecific(session)` predicate alongside its tag matcher. The gym's 2+2-minute swap formats work both sides per round, so the crediting mirrors that: a session with guard-format work (`specClosed > 0 || specOpen > 0`) feeds **both** `passing` and `retention` (the shared `guardSpecific` predicate); a session with pin, back or turtle work (any of `specMount`/`specSide`/`specBack`/`specTurtle` > 0 — the `topSpecific` predicate) feeds `top-control` ("Top control / Pinning"), once however many of those formats it logged — the escaping side has no attribute. (Per-position attributes for side control, back control and turtle were briefly added and rolled back on 2026-10-20 by the owner's call; pinning stays one attribute.) Takedowns, wrestling and leg locks have no predicate. A session qualifies for an attribute when **its tags match OR `matchesSpecific` passes** — one grant either way.

Grants are **flat per entry**: 25 XP per session / 60 per competition that touches the attribute (by tags, or for sessions by `matchesSpecific`), regardless of how many of its tags match — so tag-spamming one session cannot grind an attribute, and a session qualifying via both a tag and specific work still counts once. Each returned state carries `id`/`label`/`xp` plus the 50/25 `level`/`into`/`need` fields for the Progress characteristic cards. `sessionsToNext(state)` = `ceil((need − into) / 25)` — the qualifying training sessions still needed for the next level (a competition's 60 can leave a remainder, hence the ceiling); it powers the cards' "N sessions to LV n+1" hint.

## Belt rank (`src/belts.ts`)

The contrast with XP: belt rank is **stored** — append-only `Promotion` events ([data-model.md](data-model.md)) — because it is awarded by a coach, not earned by formula. Everything shown about it is still a pure derivation over those events under this file's rules: no clock reads (the caller supplies every date), `yyyy-mm-dd` strings compared as strings, non-mutating sorts. Rank feeds nothing else: neither `src/stats.ts` nor `src/xp.ts` reads promotions, so no stat or XP number moves when a belt does.

### The ladder — `BELTS`, `maxStripes(belt)`, `isValidRank(r)`, `nextRank(r)`
The IBJJF-style adult ladder: white → blue → purple → brown with 0–4 stripes each, then black with **degrees** 0–6 (`maxStripes`: 4, or 6 on black). `isValidRank` = known belt and integer stripes within `[0, maxStripes(belt)]` — the shared validity rule for `load()` and the `fromPromoRow` sanitizer ([sync.md](sync.md)). `nextRank` is the Promote button's target: one more stripe while under the cap, else the next belt at 0 stripes; `null` at black 6th degree.

### `promotionsAsc(promotions)`
The **raw log**, oldest → newest by `date`, then `createdAt`. Non-mutating. Nothing user-facing renders it — the UI reads the timeline below.

### `rankTimeline(promotions, todayIso)` → `{ belt, stripes, sinceIso }[]`
The effective rank history, oldest → newest. Three rules turn the append-only log into it:
1. **Per date, only the latest-created event counts** (exact `createdAt` ties break by `id`, so every device agrees). A same-day entry *replaces* that day's earlier one — this is the correction model: a mistake is fixed by re-entering its day, and it drops out of the timeline instead of breaking it.
2. **Events dated after `todayIso` are ignored** until their date arrives, so a typo'd or tampered future date can never pin the rank.
3. **Consecutive days at the same rank collapse** into one entry dated at the first, so a backdated duplicate ("white, 4 stripes" re-entered with its real July date) moves `sinceIso` back instead of resetting it.

The belt card's history renders this newest-first (last six), never the raw log.

### `currentRank(promotions, todayIso)` → `{ belt, stripes, sinceIso, beltSinceIso } | null`
The last timeline entry, or `null` with no (past-dated) events. `sinceIso` is that entry's first day; `beltSinceIso` walks back over earlier entries on the same belt. The 2026-10-16 review pinned why rule 1 exists: under the earlier "latest event, walk back the trailing run" model, a same-day mis-tap fix permanently reset the since-date (white 4 since Jul 3 → mis-tapped blue → fixed → "since Oct 16" forever, with a phantom "Blue belt" in history). Now the fix replaces the mistake and Jul 3 survives.

### `undoTarget(promotions, todayIso)` → `{ rank, dateIso } | null`
What "Undo promotion" appends: the rank in effect before the latest day's entry, **dated that same day** — so by rule 1 it replaces the promotion however many days later the undo happens. Offered only when the latest change moved **up** the ladder (`rankOrder`), so an undo never turns into a redo toggle; `null` with fewer than two entries.

### `isPromotionDate(iso, todayIso)`
A savable rank date: `yyyy-mm-dd` and `≤ todayIso`. Guards the editor's Save (a cleared input no longer silently becomes today; a future date is refused with a message) and `App.addPromotion`; `max={todayIso}` on the date input is only a picker hint — desktop browsers let you type any year past it.

### `rankLabel(r)` / `promotionLabel(from, to)`
Copy, but pinned: "White belt · 4 stripes", "Blue belt · 1 stripe", "Blue belt" at 0, "Black belt · 2nd degree"; the next promotion reads "Add 1st stripe", "Promote to blue belt", or "Award 3rd degree".

## Skill tree (`src/tree.ts`)

The Techniques screen's skill tree is the fourth module under this file's rules (the third log-derived one, after stats and xp) — pure, clock-free, nothing stored — and, like `src/xp.ts`, deliberately competition-aware (a motivation layer, never a training stat). `skillTree(tagList, sessions, competitions)` builds one branch per game-map group (`CURRICULUM_GROUPS`), one sub-group node per `CURRICULUM_SUBGROUPS` entry that has a leaf or XP, and every tag as a leaf under its place, crediting nodes on the characteristic scale verbatim: `SESSION_CHAR_XP` 25 per touching session, `COMP_CHAR_XP` 60 per competition, flat per entry, levels from `characteristicLevel` (50/25) — all three exported from `src/xp.ts` for exactly this reuse. A leaf is touched by an entry carrying its tag (exact, normalized); a sub-group by an entry touching any of its leaves or logging a typed format mapped to it; a branch by an entry touching any of its leaves or sub-groups or logging a format mapped to it by `SPEC_GROUPS` (guard formats → the matching guard sub-group **and** Guard passing; pin, back and turtle formats → their Top control sub-group **and** Escapes & defense, the turtle format through its Turtle defense sub-group — both roles of each swap round, which is one place the tree deliberately differs from the characteristics: the escaping side lights the tree but feeds no attribute). Full semantics, the owner's rulings and the outline's contract: [skill-tree.md](skill-tree.md).

## Coupling table

| If you change… | You must also change… |
| --- | --- |
| `sessionRounds` (the rolls + specific definition) | Every round stat downstream (`sessionMinutes`/`sessionHours`, `weekSummary`, `volume12w`, `yearTotals`, `yearMilestone`), the SessionRow right-slot number (`src/components/SessionRow.tsx` imports it), `sessionXp` in `src/xp.ts` (it multiplies the same definition), and the pinned numbers in `src/stats.test.ts` / `src/demo.test.ts` / `src/xp.test.ts` |
| `last30d` window length/inclusivity | `tagCounts30d` semantics inherit it; the "last 30 days" copy in `src/screens/Techniques.tsx`; boundary tests in `src/stats.test.ts` |
| Week start (`src/dates.ts — mondayOf`) | `weekSummary` bars, `focusProgress` (current-week pool), the `weeklyStreak` family (`streak`, `giNoGiStreak`, `focusStreak`), `bestWeeklyStreak`, `volume12w`, and the `M T W T F S S` letters in `weekSummary` |
| `RoundMin` union (`src/types.ts`) | `sessionMinutes` hours math; the pull-sanitizer whitelist in `src/sync.ts` and the SQL check in `supabase-schema.sql` ([data-model.md](data-model.md)) |
| `YEAR_TARGET` | Milestone tests in `src/stats.test.ts` and the demo pinned numbers in `src/demo.test.ts`, which hard-code the rendered strings (the `title`/`sub` copy interpolates the constant and follows automatically) |
| `OPEN_GUARD_TAGS` / `isOpenGuardTag` (`src/curriculum.ts`) | `openGuardMilestone` semantics and its tests in `src/stats.test.ts` ([curriculum.md](curriculum.md)) |
| The `/ajp/i` title match or a `Placement` value | `medalMilestone` tests in `src/stats.test.ts`; `Placement` is triple-declared ([data-model.md](data-model.md)) |
| `milestones()` array order | Progress screen render order (it maps the array directly) |
| `historyFeed` tie rules | The comp-first determinism tests; any snapshotting of Home's top-3 feed |
| `withSessionTags` same-reference return | The same-reference test in `src/stats.test.ts` (consumers in `src/App.tsx` / `src/screens/Techniques.tsx` — directly and via `src/tree.ts` — memoize on the raw inputs, not on this identity) |
| `formatHours` thresholds | The design renderings it matches ([design-system.md](design-system.md)); Home and Progress hour tiles |
| An XP formula or level-curve constant (`src/xp.ts` — `sessionXp`/`compXp`/`MEDAL_XP`, the 100/50 and 50/25 curves, the flat 25/60 characteristic grants) | The pinned numbers in `src/xp.test.ts` and — for the 50/25 curve and the flat 25/60 grants, which the skill tree reuses ([skill-tree.md](skill-tree.md)) — `src/tree.test.ts`; nothing else — levels silently recompute across all history (`src/demo.test.ts` deliberately asserts no XP numbers) |
| `CHARACTERISTICS` (tag matchers, `matchesSpecific` predicates, `TOP_CONTROL_TAGS`, `RETENTION_TAGS`) | The matcher and typed-specific tests in `src/xp.test.ts`; the SET of six ids changes only by the owner's call — extend matchers, don't add/remove attributes casually. Curriculum `TAG_DEFS` moves across the `passing`/`standing`/`legs` branches also shift those matchers through `groupOfTag`, and a tag **rename** must keep the whitelists' normalized spellings ([curriculum.md](curriculum.md)); the `Session` breakdown fields feed `matchesSpecific` ([data-model.md](data-model.md)) |
| `SPEC_GROUPS` in `src/tree.ts` (typed format → tree places) | The pinned mapping and typed-round cases in `src/tree.test.ts`; the sibling decision to the `matchesSpecific` predicates above — same both-roles reasoning, except the escaping side, which lights the tree's Escapes & defense branch (the turtle format through its Turtle defense sub-group) but no attribute ([skill-tree.md](skill-tree.md)) |
| The belt ladder (`BELTS`, `maxStripes`) in `src/belts.ts` | `isValidRank` consumers (`load()` in `src/store.ts`, `fromPromoRow` in `src/sync.ts`) and the `Belt` union — triple-declared with the `belt in (…)` and `promotions_stripes_check` SQL checks ([data-model.md](data-model.md)); the `.belt--{belt}` colors in `src/app.css`; `src/belts.test.ts` |
| `rankTimeline` / `currentRank` / `undoTarget` rules | The BeltCard "since" line, history and Undo, Home's rank row (glyph + label), and `src/belts.test.ts` — the correction model (a same-day entry replaces the day's earlier one) is what makes fixes and Undo work |
| `useTodayIso` (moving/removing the interval) | Midnight rollover behavior of every stat on screen |

## Testing

`src/stats.test.ts` covers each edge named above with fixed `todayIso` values — window boundaries, the weekly `focusProgress` pool (previous-week sessions excluded; empty week → `{0,0,0}`), specific rounds counted into week/volume/year totals, unfinished-week behavior for the streak variants (gi+no-gi needs both kinds per week; focus needs a tagged session, empty tag → 0), `bestWeeklyStreak` (longest historical run beats the tail run; a qualifying current week extends; a non-qualifying one never erases the best; empty → 0), the competition-milestone rules (case-insensitive AJP title match, non-AJP medals excluded, closed/half guard not open guard), pace-clause presence/absence, comp-first tie, same-reference `withSessionTags`. The XP module has its own suite, `src/xp.test.ts`, pinning every formula and matcher above, `src/belts.test.ts` pins the ladder, labels, and `currentRank` rules, and `src/tree.test.ts` pins the skill tree's structure, grants and typed-round mapping (see [testing.md](testing.md)). Extend them whenever a rule here changes (`npm test` + `npm run build` must be green before any commit).
