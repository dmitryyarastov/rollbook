# Sync

## Lifecycle

The primary localStorage key stays unchanged. Apply the Phase 3 SQL addendum before deploying. The new
client uses the existing PostgREST API. Update all devices before relying on
conditional writes. A Phase 1 client can still perform unconditional upserts
and omit the new field clocks.

1. A user edit calls `useSync.change`. `enqueue` records affected IDs or
   `app_state` in `AppData.pending` alongside the data. Only local state
   contains this queue. An acknowledgement alone preserves the previous
   recovery copy. A failed local save pauses the scheduler.
2. Launch, reconnect, foreground after 60 seconds, manual retry or a two-second
   save debounce schedules a cycle. The runner serializes cycles. Another
   edit invalidates in-flight acknowledgements and schedules a fresh pull.
3. Read each history table in stable ID order, 500 rows per request. Use
   the exact Content-Range total and actual page length, including when
   the server caps responses below 500. Reject repeated IDs, a changed
   total or an incomplete page sequence. Every cycle reads the full history
   so old backups and missing queue metadata can reconcile safely.
4. Merge per ID and per preference field. The queue references durable data.
   Recompute outstanding work from the merged snapshot and server versions
   on every cycle. This also recovers from losing an HTTP response after
   a successful write.
5. `outbox.plan` skips demo records and unchanged or newer server versions.
   Missing records use plain INSERT in batches of 100. A duplicate key
   aborts that batch. PATCH for an existing history row filters by user,
   ID and a strictly older database timestamp. A race that modifies zero
   rows or a mismatched number of returned rows requires a fresh pull.
6. Clear only acknowledged work. A failed write retains remaining work.
   Home shows pending, offline, syncing, synced, partial or failed status.
   Missing optional tables (404) and unparseable rows keep the affected
   table pending while other tables proceed. Failed reads of required
   tables prevent writes. Retries start at 2 seconds, double up to 5 minutes
   and pause offline. Retry now bypasses the timer.

## Corrections and reversible deletion

Apply the idempotent Phase 3 block in `supabase-schema.sql` first. Only new
columns are needed. The app never issues DELETE. Existing history defaults
to visible with a zero visibility clock, and existing notes default to empty.
Roll out to all devices because older builds do not filter deleted entries.

Session and competition content edits retain their ID and creation time.
The existing row timestamp controls content, including session notes. An
editor records both original versions and blocks stale saves after a pull.
As before, concurrent offline content edits use the latest timestamp.

Delete and Restore update only `deleted` and the millisecond `visibility_at`
clock. The outbox uses a separate conditional PATCH with a strictly older
visibility filter. Content PATCH requests exclude both fields. Inserts
include both so deleting a never-synced record remains reversible on other
devices. Merge chooses visibility independently, with the server breaking
exact visibility ties. A stale edit cannot resurrect a deleted record.
Keep all rows available to sync and backup. Supply `activeHistory` to
Home, Techniques, Progress and the logging shortcuts.

## Journal, event plan and recovery privacy

Journal, event plan and recovery edits use the local snapshot updater. All three stay outside the
shared preferences, outbox and remote tables. Pulls preserve all three local collections.
Browser storage and JSON exports contain plain text. A second browser needs
a manual JSON import to see the entries.

## Preferences

Optional `settings.planner` contains a list of dated slots and a map of Monday dates to weekly session targets. `readPlan` checks both imported and pulled values. Old histories may omit it. A planner edit queues only app_state and shares the settings clock with goals. Concurrent edits on different devices resolve at the settings level. The plan has no database table or foreign key to training logs.

`preferences.ts` maintains three independent millisecond clocks inside
the existing JSON state for focus, tagList and settings. Legacy snapshots
inherit the original row timestamp for each field. Untouched defaults have
zero clocks. Explicit edits advance just the edited field. Focus and settings
take the latest value, with the server winning exact ties. Tags preserve
concurrent additions once independent clocks exist. Canonicalization still
happens at both boundaries.

The shared row version `stateUpdatedAt` advances beyond the observed server
version when a merged write is needed. Existing rows use PATCH with the
original timestamp, including its full database precision, as an equality
filter. New rows use INSERT. A concurrent edit forces another read and
merge. Never replace the equality filter with an unconditional upsert.
Only the client issues these conditional writes. No database-wide trigger
or migration is installed.

## mergeById semantics

`src/reconcile.ts` — `mergeById<T extends Mergeable>` is one generic used by `mergeSessions`, `mergeCompetitions`, and `mergePromotions` **so entity merge semantics can never drift** — do not fork it. (`mergePromotions` passes no tie predicate; merged order is irrelevant for rank events, since `rankTimeline` (src/belts.ts) orders them itself.) Rules, per id:

1. Strictly-newer remote (`r.updatedAt > l.updatedAt`) replaces local; **ties keep local** (so a re-pull of your own push is a no-op). `mergeById` takes an optional `preferRemoteOnTie(l, r)` predicate; `mergeSessions` passes `recoversBreakdown`, which on an exact tie lets the **richer copy win**: the remote row replaces local when it carries **more typed specific rounds** (`specBreakdownSum(r) > specBreakdownSum(l)`, src/specific.ts), provided both copies agree on the `specific` total and the remote breakdown stays **within** it (`specBreakdownSum(r) <= r.specific` — app-written rows keep breakdown === `specific`). This repairs version skew: a build that predates a `spec_*` column drops it on pull, and after that device updates, `normalize()` backfills zero — the same row at the same `updatedAt`, minus part of its breakdown. For a pre-format build that is the whole breakdown; for a build that knew only some formats it is just the newer ones (a row with 1 closed-guard + 2 side-control rounds, pulled by a closed/mount/open build, keeps its 1 and loses the 2). That partial loss is why the rule compares sums instead of the original "all-zero local vs non-zero remote" test, which it would have slipped past. The rule is one-directional by construction: a poorer remote copy never replaces real local values, a different total is treated as a different fact (no replacement), and a remote breakdown exceeding its own total — impossible for an app-written row, so tampering — is never adopted. Pinned by the three "version skew" tests in `src/sync.test.ts` (all-zero, partial, over-total).
2. Remote-only rows are appended, sorted by `date` asc then `createdAt` asc (string compare on the yyyy-mm-dd date — correct, and no JS `Date` involved).
3. Local-only rows are **always kept** — remote is not authoritative for deletions; a tampered/emptied remote table can never erase local history. (A real hand-tampered `demo-99` row was once found in the DB and was invisible in-app because of the demo filter + this rule.)
4. Remote `demo-` rows are filtered out via `isPushable` before merging.
5. **Same-reference bailout**: when nothing changed, the function returns the original `local` array reference so React state updates bail out and no re-render/persist happens on every 60 s visibility pull.


`mergeAppData` combines all three history arrays with the merged preferences
and preserves reference equality on unchanged pulls.

## Sanitizers (pull side)

With no auth, every remote row is attacker-writable, so `pullAll` maps everything through sanitizers before it can reach state or stats. Rule of thumb encoded in all four: **structurally unusable → drop the row (`null`); fixable → clamp to a sane default.** Junk rows in the response array are silently filtered out.

`fromRow` (sessions):

| Field | Rule |
|---|---|
| `id` | non-empty string, else **drop row** |
| `date` | `/^\d{4}-\d{2}-\d{2}$/`, else **drop row** (verbatim string, never through `Date`) |
| `created_at`, `updated_at` | `Date.parse`-able string, else **drop row** |
| `title` | string, else `''` |
| `gi` | `=== true`, else `false` |
| `rolls`, `subs_for`, `subs_against` | `count()`: number-coerced, rounded, floored at 0 (`subs_*` persist for historical rows only — the UI stopped counting 2026-10) |
| `specific` | `count()` additionally capped at 1000 — `Math.min(1000, count(…))`, matching the SQL `specific between 0 and 1000` check |
| `spec_closed`, `spec_open`, `spec_side`, `spec_mount`, `spec_back`, `spec_turtle` | same rule as `specific` — `Math.min(1000, count(…))` each, matching the six SQL `between 0 and 1000` checks (the typed specific-format breakdown; sanitized independently, the total/sum lockstep is an app-write guarantee, not a pull-side repair — the one place sum and total meet after a pull is the `recoversBreakdown` tie-break, which refuses to adopt a breakdown over its total) |
| `round_min` | must be in `[4, 5, 6, 8]` (`ROUND_MINS`), else `5` |
| `duration_min` | integer 1–600, else `null` (legacy-compatible) |
| `intensity` | must be in `[1, 2, 3, 4, 5]` (`SESSION_INTENSITIES`), else `null` |
| `tags` | array filtered to string members, each folded to its canonical spelling and duplicates collapsed (`canonicalTags`, src/curriculum.ts — see the rename section below), else `[]` |
| `time` | string matching `/^([01]\d|2[0-3]):[0-5]\d$/`, else `null` |

`fromCompRow` (competitions): same id/date/timestamp drop rules; `title` defaults to `'Competition'`, `cardio` must be in 0–5 (`CARDIO_RATINGS`) else `0`, `placement` must be a string in `PLACEMENTS` (`'none' | 'bronze' | 'silver' | 'gold'`) else `'none'`, `worked_well`/`didnt_work` default `''`, `tags` is an array filtered to string members, folded to canonical spellings and deduplicated, else `[]` (the same rule as session tags — it is a real `text[]` column, not jsonb), and `matches` goes through `sanitizeMatches`:

- non-array → `[]`; list truncated at **`MAX_MATCHES = 50`**;
- entry with `outcome` not in `['win','loss','draw']` → **entry dropped** (outcome is semantically essential, no sane default);
- `myPoints`/`theirPoints` → `count()` capped at **`MAX_POINTS = 1000`**; `submission` → trimmed string else `''`.

The caps matter: `matches` is a jsonb column and `supabase-schema.sql` only checks `jsonb_typeof(matches) = 'array'` — **these client caps are the only per-field enforcement the jsonb ever gets** (unlike sessions, where the SQL CHECK constraints mirror the TS ranges). Matches live as jsonb *on* the competitions row rather than in a child table because anon cannot DELETE: child rows could never be reconciled, so the whole competition is the atomic LWW unit.

`fromPromoRow` (promotions): same id/date/timestamp drop rules, and then **drop, never clamp**, on the rank itself — `belt` must be a string in `BELTS` and `stripes` (number-coerced) an integer within that belt's cap (0–4, or 0–6 degrees on black), both checked by the shared src/belts.ts — `isValidRank`, mirroring the SQL `belt in (…)` and `promotions_stripes_check`. The belt and stripes are the event's whole meaning: a clamped or defaulted rank (say, an unknown belt read as `'white'`, or 7 stripes cut to 4) would be a *guessed* promotion that could silently re-rank the character as the latest event. Dropping is the safe failure: a genuine event still lives on the device that created it, whose next blind push rewrites the tampered remote row. `user_id` is not read back.

`fromStateRow` (app_state): drops the row only on an unparsable `updated_at`; every field inside the blob falls back per-field to `emptyData()` defaults (`src/store.ts`). Note `tagList` falls back when the remote list is empty, not just malformed; a non-empty list is folded to canonical spellings with duplicates collapsed (first position kept, order otherwise untouched), and `focus.tag` is folded the same way.


## Playbook: adding a synced field to sessions

Whitelisted value sets are **triple-declared** — TS union, pull-sanitizer whitelist, SQL CHECK — and all three must accept/reject identically (e.g. `RoundMin` `4|5|6|8`; session `SessionIntensity` / `SESSION_INTENSITIES` / `intensity between 1 and 5`; competition `Placement`; and the matching `time` regex). Bounded numeric fields such as `duration_min`, `specific`, and the six `spec_*` format columns must match sanitizer and SQL bounds too. The October 2026 "More specific-training formats" addendum (`spec_side`/`spec_back`/`spec_turtle`: three integer columns, default 0, 0–1000 both in the sanitizer cap and the SQL check) is the latest worked example — the same shape as the month's first formats addendum (`spec_closed`/`spec_mount`/`spec_open`), which followed the single `specific` column; September 2026's duration/RPE is the nullable-field variant. A new specific-training format also needs its `SPEC_FORMATS` entry in `src/specific.ts`, the single list the UI and the breakdown sum read (see the coupling table in [data-model.md](data-model.md)).

1. **`src/types.ts`** — add the field to `Session` (union type if it's an enum).
2. **`src/store.ts` — `load`** — default the field for pre-existing localStorage blobs (as `time: typeof s.time === 'string' ? s.time : null` does).
3. **`src/syncRows.ts`** — extend `SessionRow`, `toRow`, and `fromRow` (sanitizer rule: drop-row vs clamp, matching the table above).
4. **`supabase-schema.sql`** — append a new delimited, **idempotent** addendum section (`alter table … add column if not exists`, plus a CHECK mirroring the TS/sanitizer whitelist). Never edit earlier sections — they are a run history. The anon key cannot DDL: apply the section through the Supabase MCP server (`apply_migration`, connected for training-hub sessions since 2026-10) after showing the owner the SQL, or have the owner paste it into the Supabase SQL editor.
5. **Ordering: run the ALTER before deploying the build that pushes the column.** A push from the new build against the old schema is a 400 (PGRST204) and sync goes loud-red until the ALTER runs. Pushing to `main` deploys (GitHub Pages), so: run SQL first, then push the commit.
6. **`src/sync.test.ts`** — extend the round-trip test (`fromRow(toRow(s))` ms-exact) and add malformed-value cases for the sanitizer rule.
7. Test version skew. Equal timestamps never cause an upload. Preserve richer local values and test recovery from a richer remote row.
8. `npm test` and `npm run build` green before commit (see [testing.md](testing.md), [operations.md](operations.md)).

## Playbook: adding a synced entity (a new table)

Model it on competitions end-to-end. Promotions (belt rank events, October 2026) are the latest and smallest worked example — a flat row, no jsonb, no tie predicate — and each step below names what they did:

1. Use an append-only entity with id, date, createdAt and updatedAt.
2. Add the type, defaults, validation, normalization, backup and restore paths.
3. Add row mapping in `syncRows.ts`, merge behavior in `reconcile.ts` and pagination in `sync.ts`, plus queue keys and conditional writes in `outbox.ts`.
4. Missing optional tables must report partial coverage and retain pending work.
5. `supabase-schema.sql` addendum: table with CHECKs, index on `(user_id, date)`, RLS enable, drop-then-create anon select/insert/update policies (`with check (user_id = 'dmitrii')`), and `revoke delete … from anon`. No timestamp defaults/triggers. *Promotions:* "Belt promotions (added 2026-10)" — a `belt in (…)` check plus a named cross-field `promotions_stripes_check` (the cap depends on the belt), the pattern for any rule that spans two columns.
6. Stats stay entity-proof by type: every training aggregate in `src/stats.ts` takes `Session[]` only (the deliberate competition-aware exports are `historyFeed`, the render-only history list, and the goal milestones `medalMilestone`/`openGuardMilestone`), so new entities cannot leak into streak/hours/rounds by accident — preserve that (see [stats.md](stats.md)). *Promotions:* read only by `src/belts.ts` and the UI; neither stats nor XP sees them.
7. Mirror the full `src/sync.test.ts` battery: round-trip, drop rules, clamp rules, merge semantics, same-reference bailout, both mergeAppData branches, push URL/headers/demo-filter, 404 tolerance. *Promotions:* the "promotion rows" block (round-trip, drop cases), demo-filtered merge + same-reference, "adopts pulled promotions", and the push/pull 404-tolerated / other-status-rejects pair; existing `mergeAppData` fixtures gained `promotions: []`.

## Coupling table

| If you change… | You must also change… |
|---|---|
| any whitelisted value set (`RoundMin`, `CardioRating`, `Placement`, `Belt`, `time` format, …) | all three declarations: `src/types.ts` union, `src/syncRows.ts` sanitizer whitelist/regex (for `Belt` and its stripe caps: `isValidRank` in `src/belts.ts`), `supabase-schema.sql` CHECK — identically |
| `Session`/`Competition`/`Promotion` shape | `src/store.ts` `load` defaults, `src/sync.ts` row types + `toRow`/`fromRow` (or the comp/promo twins), SQL addendum, `src/sync.test.ts` round-trip |
| a tag's canonical spelling or aliases (`TAG_DEFS` in `src/curriculum.ts`) | nothing in `src/sync.ts` — the sanitizers call `canonicalTags`/`canonicalTag` and follow; the folding cases in `src/sync.test.ts` if they use that tag; keep the fold idempotent and alias-only (the rename section above) |
| edit/delete | keep content and visibility edits independent and test simultaneous updates |
| `mergeAppData` | cover all entity arrays and unchanged references |
| store updater | verify saves during pull and upload in `syncRunner.test.ts` |
| local mutation | call `change` and use `editPreference` for a preference field |
| progress states | update `SyncNote` in Home and the runner tests |
| `SYNC_USER_ID` / auth model | every RLS policy in `supabase-schema.sql` (migration notes at the end of its first section), `baseHeaders` bearer token |
