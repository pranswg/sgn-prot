# AGENTS.md

Working notes for AI agents and humans editing this repository. Everything here
is either a rule that **cannot be inferred from the code**, or a map that saves
navigation time. If a rule below is unclear, ask rather than guess.

## Commands

```bash
npm run verify              # typecheck + tests + lint, run this
npm run typecheck           # tsc -b, ~5s warm
npm test                    # node:test, ~0.6s
npm run lint                # oxlint, ~0.5s
npm run build               # tsc -b + vite build
```

`npm run verify` is the gate: all of it must exit clean before a change is done.
The whole cycle is about six seconds, so re-run it after every edit rather than
batching checks at the end. Do **not** run `npm run dev`; there is no
interactive terminal here.

### Backend: Supabase

The app is gaining a backend, phased in from easiest to hardest. Phase 1
(scaffold: schema, seed, read-only RLS), Phase 2 (auth swap: sign-in/out, session
restore, read-only profile cache), Phase 3 (read-only reads into the stores on
load), Phase 4 (write-through stores: every domain mutation persists to
Supabase), and Phase 5 (RBAC: the admin write path, permission-based RLS, and a
server-backed audit trail) are done. Offline (Phase 6) was dropped, and Phase 7
(backup restore + destructive reset now write to the server, not just local
state) is done. The migration plan lives on the Desktop at `backend-plan.md`, not
in this repo.

- The database schema and seed live in `supabase/migrations/`. `npm run db:push`
  applies them to the linked project (`supabase link`), `npm run db:lint` checks
  them. `npm run db:push` cannot run on an unlinked machine.
- Schema posture: one table per Zustand store, entries as whole JSONB docs in a
  `data` column; admin/security tables are normalized. Reads are open to any
  authenticated user (except `audit_logs`/`login_history`, which are gated by
  their `view-*` permission). Phase 4 added interim **authenticated** write
  policies per data table (migrations `0006`–`0009`); Phase 5e (`0011`) replaced
  them with the twenty-one-permission RLS. `assignment_presets` is owner-scoped
  (`auth.uid() = owner_id`). `roles` seeds the builtin `admin` role with all
  twenty-one permissions from `src/lib/rbac.ts`; the seeded login is `admin` /
  `admin1234` (published backstop, must change).
- Choir scoping (Phase 8, `0017_choir_scoping.sql`): the PNK split needed no new
  tables and no client write change, because a PNK member or trainee already
  round-trips as a whole-document row carrying `choir` in `data`. The migration
  adds a generated `choir` column to `members` and `trainees` (only `'pnk'` is
  PNK, everything else is AWS, mirroring `choirOf()`) plus an index on each, so
  server-side reads and reports can name a choir instead of parsing JSONB. The
  column is generated, so client upserts must never send it. Permissions stay
  shared: per-choir access would be a new permission, not a policy change.
- Write-through (Phase 4): `src/api/db.ts` is the only domain-write path
  (`upsertRow`/`deleteRow`/`deleteAllRows`/`upsertOwnedRow`/`upsertSettingsRow`);
  it no-ops when Supabase is unconfigured, so tests and offline dev stay
  localStorage-only. `src/lib/writeThrough.ts` `persist({ write, rollback,
  failure })` applies the optimistic change, then on error restores the captured
  slice and toasts (the notifier is injected in `App.tsx`). Phase 7 added the
  bulk paths: `deleteAllRows` (PostgREST refuses an unfiltered DELETE, so it
  filters `id <> ''`) powers the server-backed `clear()` on the member, Suguan
  and settings stores. Backup restore no longer reuses the local-only
  `importData`: it splits the two roles — `importData` stays pure (server
  hydration on load), while `memberStore.restoreData` /
  `suguanStore.restoreData` upsert the restored rows and delete the rows the
  backup dropped, `settingsSync.restoreSettingsRow` does the same for the shared
  settings document, and `settingsSync.clearSettingsRow` deletes the shared
  `settings` row. Settings and worship schedules share one row via
  `src/lib/settingsSync.ts`.
- RBAC + admin write path (Phase 5): migration `0010_admin_rpc.sql` adds
  `profiles.status_reason`, the SQL permission helpers (`all_permissions()`,
  `admin_only_permissions()`, `current_permissions()`, `has_permission()`), and
  the `SECURITY DEFINER` RPCs the client calls (`admin_create_role` /
  `admin_update_role` / `admin_delete_role` / `admin_set_role_permissions` /
  `admin_update_account_metadata` / `admin_set_account_status`). They authorize
  through `auth.uid()` + `has_permission()`, are revoked from `public` and
  granted to `authenticated`, and name params `p_*` to dodge column/param
  ambiguity. `src/lib/rbacParity.test.ts` parses the marker-delimited permission
  lists across the migrations (the last `@permissions`/`@admin-only` block wins)
  and fails if they drift from `src/lib/rbac.ts`. **No permission is Admin-only
  any more** (Phase 5f, `0014_open_permissions.sql` empties
  `admin_only_permissions()`): the administrator decides who holds each one, so
  the role matrix and the per-user permission checkboxes are all checkable. The
  `admin_only_permissions()` function stays as the single place to re-restrict a
  permission later; Admin still holds every one through `all_permissions()`.
  `koro-maker` is a real permission now (Choir Management); the Koro Maker page
  is gated on `koro-maker` **alone** (`edit-members` used to be an accepted
  fallback, which made the permission impossible to revoke — migration `0016`
  grandfathers every role and per-user grant that already held `edit-members`,
  so nothing loses access by the tightening), and the Settings /
  Administration pages follow `change-settings` / any `ADMINISTRATION_PERMISSIONS`
  instead of the Admin role (the Administration screen also hides each section
  the caller cannot act on). The
  three GoTrue-only operations (create user, reset password, ban/unban) run
  through the `admin` Edge Function (`supabase/functions/admin/index.ts`,
  deployed with `npm run functions:deploy`, held under `.oxlintrc.json`
  `ignorePatterns`), which verifies the caller's JWT + `manage-users` permission
  and uses the service-role key. App-level failures come back HTTP 200 as
  `{ error: { code, message } }`. Client surface is `src/api/admin.ts`; roles are
  cached in `adminStore` and `usePermissions` stays synchronous. Disable sets
  `profiles.status` AND bans the auth user so live JWTs die.
- Permission-based RLS (Phase 5e): migration `0011_rls_write_policies.sql` drops
  the interim `authenticated write …` policies and recreates them per command on
  `members`/`trainees`/`suguans`/`organista_suguans`/`koro_documents`/`settings`,
  each calling `public.has_permission(...)`. Reads stay open on the data tables.
  Because the client write path **upserts**, Postgres checks both the INSERT and
  UPDATE policies, so create/edit permissions are unioned on insert+update (a
  role that can edit may also upsert a new row); deletes take their own
  permission. `assignment_presets` stays owner-scoped; `profiles`/`roles`/
  `role_permissions` keep no direct authenticated write policy.
- Server-backed audit trail (Phase 5d): migration `0012_audit_login.sql` adds the
  `SECURITY DEFINER` RPCs `log_audit` / `log_login` (actor/user derived from
  `auth.uid()` + `profiles`, never trusted from the client) and gates
  `audit_logs`/`login_history` reads behind `view-audit-logs` /
  `view-login-history`. `adminStore` keeps an optimistic local entry then pushes
  best-effort (`refreshSecurity()` hydrates the tables on Admin sign-in; only
  successful logins persist, since a failed one has no session). Session
  termination is the only still-deferred piece (5d); its button stays disabled.
- Seeding an Admin by raw SQL into `auth.users` is fragile: GoTrue scans its
  token columns (`confirmation_token`, `recovery_token`, `email_change`,
  `email_change_token_new/current`, `phone_change*`, `reauthentication_token`)
  as non-nullable strings, and resolves email/password sign-in through
  `auth.identities`. Both must be populated or every login fails with the app's
  generic "do not match" message. `0003` sets the token columns to `''` and
  inserts the identity; `0005` repairs a database provisioned before that fix.
- Auth runs through Supabase Auth (see "Sign-in is server-backed" below). Admin
  account/role mutations now go through the Phase 5 RPCs and the `admin` Edge
  Function; the only still-deferred piece is session termination (5d), which
  keeps its button disabled.
- `.env.local` holds `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` and is
  gitignored (`*.local`). The service_role key must never be committed or
  bundled; it is only used for one-off server-side checks.
- The **repo stays data-free** rule still holds: choir data lives in the hosted
  Supabase database, never in a file in this repository.

Tests use `node:test` with the glob `src/**/*.test.ts` (36 files today), loaded
through `scripts/test-aliases.mjs`, which teaches Node to resolve the `@/` alias
and extensionless relative imports. Two consequences:

- Tests must stay in plain `.test.ts` files with **no JSX**, because the runner
  has no DOM.
- Import with an explicit extension (`./phDate.ts`) or a `@/` alias. A bare
  extensionless relative path will not resolve from a test file.

Backend tests worth knowing (all added for Phases 3/4): `lib/serverData.test.ts`
(row unwrapping + settings-row split), `lib/settingsRow.test.ts`,
`lib/writeThrough.test.ts` (single + batch rollback), and the store tests
`store/koroStore.test.ts`, `store/memberStore.test.ts`,
`store/settingsStore.test.ts`, `store/authStore.test.ts`. Phase 5 adds
`lib/rbacParity.test.ts` (TS↔SQL permission-list parity),
`lib/rlsPermissions.test.ts` (every `has_permission('…')` in the RLS migrations
is a real `Permission`, so a typo can't silently deny), and
`lib/securityLogs.test.ts` (server audit/login row → store entry). When you add a pure
function worth protecting, add cases next to it rather than leaving behaviour
implicit.

`tsconfig.app.json` enables `noUnusedLocals` and `noUnusedParameters`, so a
typecheck failure about an unused import is usually a real leftover from an edit
rather than noise. Keep these enabled.

## The two rules that matter most

### 1. The PDF must match the preview exactly

`src/features/suguan-builder/SuguanSheetPage.tsx` (preview, DOM) and
`src/features/suguan-builder/suguanPdfExport.tsx` (PDF, jsPDF) render the same
printed sheet and **must produce identical output**. The preview is the source
of truth for layout. Never add a PDF-only offset, nudge, or spacing constant to
make the PDF line up.

All shared geometry lives in `src/lib/suguanExport.ts`:
`SignatureGeometry`, `computeSuguanLayout`, `buildSections`,
`computeNameLayout`, `fitFontSizePt`, `PT_TO_MM`, and the `SIG_*` constants.
Excel output in the same file consumes the same geometry. If you need a new
layout value, add it there and consume it in both renderers, then add a
regression test to `src/lib/suguanExport.test.ts`.

An Extra Occasion has **no renderer of its own**.
`buildExtraOccasionSheetSuguan` (`extraOccasionData.ts`) adapts the occasion
into a Choir Suguan sheet, and the preview, PDF, Excel and Word exports all
push that sheet through the same renderers and the same geometry, from
`extraOccasionSharedExport.ts`. `extraOccasionExport.ts` holds only the export
options bag and the record adapter: do not add occasion-only layout constants,
and do not give any renderer a second occasion path.

The occasion sheet's own section scheme lives in that adapter, not in a
renderer. `buildExtraOccasionSections` bands every assignment by **choir** and
then by **gender** — `WOMEN` then `MEN`, never by voice position — and
`buildExtraOccasionSheetSuguan` turns each band into a section. One choir in
play prints only its gender band; a **combined** roster (AWS + PNK singers on
one occasion) prints an `AWS Choir` / `PNK Choir` band as well, and every choir
after the first carries `pageBreakBefore` so the two are never mixed onto one
page (the shared flow starts a new page in the preview and PDF, Word breaks the
paragraph, Excel breaks below the previous row). The occasion sheet prints **no
service band** — an occasion is named by its own heading, so `PAGSAMBA · 9:00 AM`
is gone. `SuguanScheduleSection.pageBreakBefore` / `SuguanSheetSection.
pageBreakBefore` exist for this and stay unset everywhere else.

This rule exists because a real bug shipped: the PDF renderer was missing a
`sig-gap` branch that the preview had, so signatures rode up over the table
while the preview looked correct. Signature gap is `SIG_GAP_ROWS = 2.5` and
signatures are never scaled under fit-page mode.

A roster that already fits one page must not spill onto a second one just for
the signature block. When the table alone fits the page but table + signatures
do not, `computeSuguanLayout` tightens `sectionLabelRowH` and `bodyRowH` by one
factor (`layout.scale`, floored at `MIN_ONE_PAGE_ROW_SCALE = 0.8`) so the
signatures ride on that same page. Only row heights compact: font sizes —
names, labels, title, and signatures — stay exactly as selected, and
`layout.bodyFontSizePt` still carries the selected name size. A roster whose
table needs more than one page still paginates at `scale = 1`.

**Never index `FONT_SIZE_PRESETS[fmt.fontSize]`.** `DocFontSize` includes
`custom`, which has no static preset, so that index is a lie the type system
only catches because the record is keyed `Exclude<DocFontSize, 'custom'>`.
Call `resolveFontSizePreset(fmt)` instead — it returns the static preset or
derives one from `customBodyFontSize`. `layout.nameFontSize` and
`layout.bodyFontSizePt` carry the selected member-name size to preview, PDF,
Word, and Excel; `layout.fs` supplies normal-size non-name text for Choir
Suguan. A new renderer must use these shared layout values rather than
re-reading the preset itself.

`scaleFontSizePreset` derives custom settings from the `normal` preset rather
than exposing independent inputs. In the Choir and Extra Occasion Suguan
renderers, the selected body size controls roster names only; the shared layout
adjusts name rows and column width as needed while keeping titles, headers,
schedule labels, and signatures at Normal size. Long rosters paginate instead
of shrinking the selected name size. The shared `DocumentSetupStep` keeps
Organist Suguan's existing preset-wide scaling. The custom size is clamped to
`CUSTOM_BODY_FONT_MIN..MAX` and rounded to a half point in `normalizeDocFormat`,
so a cleared or garbage input falls back to `normal` rather than reaching the
layout maths as `NaN`.

`DocumentSetupStep` is shared by the Choir, Organist, and Extra Occasion
makers. Its `tableSpacingBeforePt` / `tableSpacingAfterPt` settings apply only
to roster names, never table headers, section labels, titles, headings, or
signatory paragraphs. Normalize older saved formats to zero spacing. Spacing
must not influence font-size or fit-page scaling; it may increase row height or
pagination only. The shared Choir/Extra Occasion table geometry, PDF, preview,
Excel row heights, and Word name paragraphs must stay aligned; the Organist PDF
and Word table renderers consume the same format fields.

### 2. Fonts are self-hosted as `SuguanSheet`, not `Inter`
`src/assets/fonts/Inter-{Regular,Bold}.ttf` are registered in `src/index.css`
under the family name **`SuguanSheet`** and used by both the preview and the
PDF export for Choir Suguan. Do not rename the family to `Inter`. The app's own
UI deliberately uses a different font, and registering this file as `Inter`
restyles the entire application. Extra Occasion is the intentional exception:
its shared sheet renderers use the bundled Book Antiqua files via the scoped
`ExtraOccasionSheet` family to match the user's PDF reference. Keep the preview
and all exports on the same occasion-specific face.

The Organist Suguan PDF keeps a second bundled font:
`src/assets/fonts/SegoeScript.ttf` is a copy of the Windows system font,
imported as a URL and base64-fed into jsPDF (`addFileToVFS` + `addFont` +
`setFont`) so the "SUGUAN NG MGA ORGANISTA" heading is real vector text, not a
canvas raster. Do not revert it to a times/helvetica heading; the user insisted
the Segoe Script look stays. It fails closed to `times` bold if the asset
cannot be fetched.

## Dates and time zones

Canonical calendar dates are **`YYYY-MM-DD` strings**, never `Date` objects.
Helpers live in `src/lib/phDate.ts`; worship-block planning is in
`src/lib/suguanDates.ts`.

- All display and "now" logic is pinned to `Asia/Manila` (`PHT_TIME_ZONE`).
  Convert an instant with `toDateKeyFromInstant`, and get today with `todayPHT()`.
- Never write `new Date('2024-01-05')`. It parses as UTC midnight, so in PHT it
  becomes the previous day.
- Never use local `getDay()` or `getDate()` for choir calendar math.
- Never derive a date via `toISOString().slice(0, 10)`; that converts through
  UTC and shifts the day.
- Use `isDateKey()` to decide whether a date is usable before doing math on it.
  A blank Suguan date is a normal state, not a bug to paper over.

Date and layout logic is covered by `src/lib/suguanDates.test.ts` and
`src/lib/suguanExport.test.ts`. If you touch date behaviour, add cases there.

### Domain rules

- **A new Suguan has no dates.** `defaultCoverage()` returns
  `startDate: ''`, and `planEventsFromCoverage` returns `[]` for a blank date
  rather than falling back to `todayPHT()`. Every printed date must be one the
  user chose. Never reintroduce a clock-based default here; if you need "now"
  for a live preview, ask first.
- **Pagsasanay** is exactly what the user entered. Never derive or adjust it.
- **Pagtupad** is derived from the worship schedule, either
  Wednesday–Thursday or Saturday–Sunday. See
  `src/core/constants/worshipSchedules.ts`.
- **A worship schedule's Label is the name the Organist Suguan prints.**
  `scheduleDisplayLabel` (`organistaSuguanService.ts`) returns
  `schedule.label`, falling back to day + time only for a label-less record.
  The picker, the service cards, and the PDF/Word headings all go through it;
  do not re-derive the heading from `weekday` + `scheduleTime`, or the rows and
  exports drift from System Configuration.
- `date-fns` is installed but unused. Leave it alone; do not remove it and do
  not start using it.

### Conflict scopes: a Choir Suguan and an Extra Occasion never mix

Two independent rules, deliberately kept apart:

- **A Choir Suguan books a member at an instant.** `src/features/suguan-builder/doubleBooking.ts`'s
  `membersBookedAtSameInstant` matches another record only on an identical
  `date` + `time`, and it skips every record carrying `extraOccasion`, so an
  Extra Occasion never marks a member in the Choir builder and vice versa. The
  Choir builder keeps this rule unchanged: no 90-minute window and no expiry.
- **An Extra Occasion conflicts by date column.**
  `extraOccasionConflicts.ts` compares the authoritative Pagsasanay/Pagtupad
  dates: a shared date with times within `TIME_CONFLICT_THRESHOLD_MIN` is
  `time-overlap`, a shared date further apart is `same-day`, and either side
  undated is `unknown-date`. `comparisonRefs` drops any other occasion that is
  already done — `isOccasionDone` uses the **later** column date and the
  occasion's time in PHT, so a member is free again once that other occasion has
  been fulfilled. A record deleted from Suguan History needs no flag: it is
  simply absent from the store.

`conflictingMemberIds` is what puts the amber mark on a member the user has *not*
added yet (`detectMemberConflicts` only sees members already on both rosters),
and `useOccasionConflicts` is the shared controller behind the queue and the
"already has a suguan" window — both the single maker and the Multiple planner
use it, so the two cannot drift. The marks reach the workspace as `conflictIds`,
which the occasion layout merges over an empty same-timestamp set; the Organista
picker in Special Duties takes the same marks. Moving a member off another
occasion edits a live session occasion in the planner, and a saved record through
`removeMemberFromSuguan` (the store-shape twin of `removeMemberFromOccasion`).

## Where state lives

Zustand stores in `src/store/`, each persisted to `localStorage` with a
migration function. **UI-only changes must not change a persisted shape.**

| Store | localStorage key | version |
| --- | --- | --- |
| `memberStore.ts` | `choir-members` | 8 |
| `suguanStore.ts` | `choir-suguan` | 9 |
| `settingsStore.ts` | `choir-settings` | 3 |
| `assignmentPresetStore.ts` | `choir-assignment-presets` | 1 |
| `sidebarStore.ts` | `sidebarExpanded` | 1 |
| `navStore.ts` | `choir-nav` | 1 |

`authStore.ts` no longer appears here: it stopped using `localStorage` in the
Phase 2 auth swap. Its session comes from Supabase Auth and its `accounts` cache
is refetched from `public.profiles` on load (see below).

**The repo must stay data-free.** Everything the user types — locale congregation
name, worship schedules, service types, members, Suguan records — lives in the
browser's `localStorage` (or, increasingly, the hosted Supabase database); none
of it is ever written to a file in this repository. Pushing code never ships
their input. With the auth swap there is no longer any account artefact in the
repo at all: the default Admin is seeded by `supabase/migrations/0003_seed.sql`,
and its plaintext password (`admin1234`) is a published backstop documented here
on purpose. If a store or feature ever needs to persist user input to disk (a
data file, an export written into the project, a local DB), stop and ask first:
it would violate this rule. Drops and accidental files from Settings'
backup/export belong in `.gitignore`, not in a commit.

`settingsStore` holds the three editable reference lists: service types, duty
roles, and voice positions. Each stored item carries `custom: boolean`; entries
without it came from constants and are labelled `(standard)` in the UI. If you
add a field, bump the store `version` and extend its `migrate`.

`navStore` persists only `page`, `selectedSuguanId`, and `previousPage`, so a
reload returns the user to the screen they were on. It is **not** free to
change. There is no router, so `page` is the entire navigation model, and the
"start a new Suguan" dialog depends on it:

- Entering the builder swaps `page` immediately, which mounts the builder
  *behind* the dialog. `builderReturnPage` records the page the user was on so
  dismissing the dialog can send them back. Without it, clicking the backdrop
  leaves them on an empty step 0 with no way home except the close button.
- **Every** entry point must arm that origin, not just `startNewSuguan`. The
  sidebar, mobile bottom nav, and breadcrumb all go through `navigate`, so
  `navigate` records it too. Adding a fourth entry point means updating both.
- Arm it only when `page !== 'suguan-builder'` already, or "start over" from
  inside the builder would record a self-return.
- `dismissNewSuguan` and `onStartNew`/`onCopy` must both clear it. Left armed, it
  fires later and yanks the user away from a builder they are working in.
- `editSuguanInBuilder` deliberately leaves it `null`: editing a saved Suguan
  opens no dialog, so there is nothing to dismiss.
- `copySuguanAsNew` / `copyExtraOccasionSuguanAsNew` (Suguan Detail's "Save as
  new") also leave it `null`. They open the editor seeded from the viewed
  record through `copySuguanId` / `copyExtraOccasionSuguanId` while leaving the
  edit targets (`builderSuguanId` / `extraOccasionSuguanId`) `null`, so pressing
  Save writes a new history entry instead of overwriting the original.
- The one-shot flags (`directoryStart`, `selectedHistoryMemberId`,
  `builderReturnPage`, `copySuguanId`, `copyExtraOccasionSuguanId`) and the
  open-record targets (`builderSuguanId`,
  `organistaSuguanId`, `extraOccasionSuguanId`) are deliberately **not** persisted,
  so a reload cannot re-open a dialog or replay a filtered directory. The
  rehydrate `merge` also drops a persisted `suguan-builder` or `pnk-suguan-builder`
  page to the dashboard, because the builder's draft is in-memory and would come
  back empty. Both builder pages arm `builderReturnPage`; `startNewSuguan`,
  `editSuguanInBuilder` and `copySuguanAsNew` take an optional choir and land on
  the matching builder.

`StartModeDialog` receives the whole `suguan` list just to populate its copy
list, and it is not keyed by page, so `SuguanBuilderPage` resets `startOpen`
from `existing` rather than remembering that the user already chose.

Most persisted stores expose `importData()`, but since Phase 7 that is **only**
the server-hydration path — it applies a snapshot locally and never writes back.
Backup restore and the destructive resets go through the server-writing paths
instead: `memberStore.restoreData` / `suguanStore.restoreData`,
`settingsSync.restoreSettingsRow`, the server-backed `clear()` methods, and
`settingsSync.clearSettingsRow`. **`authStore` deliberately has neither** —
accounts live in Supabase and are never written to the backup file, because
restoring a JSON file should never install someone else's accounts. Do not add an
import path to it later without asking.

### Two choirs, two sealed Master Lists

The app serves **AWS** (Adult Worship Service) and **PNK** (Pagsamba ng
Kabataan). They are two separate Master Lists: **no member, trainee, Suguan or
Koro crosses between them**, and there is deliberately no "move to AWS" action.
A member in one list is simply absent from the other, so duplicate detection,
counts, pickers and the Members History archive all read one pool at a time.

- `src/lib/choirs.ts` is the only scoping layer: `Choir` (`'aws' | 'pnk'`),
  `CHOIR_LABELS`, `CHOIRS`, `choirOf`, `membersOf`, `traineesOf`. `choir` is
  **optional** on `Member`/`Trainee`/`MemberInput`/`TraineeInput` and
  `choirOf(record)` reads a missing value as **AWS**, which is why every record
  saved before store version 8 (and every test fixture) still works. The store
  stamps `choir` on every write and migration, so read the field through
  `choirOf`, never with a truthiness check.
- One store, one `choir` field — not a second store. Write-through, backup,
  restore, import and permissions stay one path. Store version 8 migrates
  existing rows to `aws`.
- **Pages take a `choir` prop**, not a fork: `MasterListPage`,
  `AttendancePage`, `TraineePage`, and `MembersHistoryPage` are mounted twice by
  `src/app/Layout.tsx`. `Page` gained `pnk-master-list`, `pnk-attendance`,
  `pnk-trainees`, `pnk-members-history`; `CHOIR_PAGES` in `src/lib/sidebarNav.ts`
  maps the three list features to their per-choir page, so use it instead of a
  literal page id. Attendance is the exception in `CHOIR_PAGES`: its two pages
  are reached from the sidebar groups, not from a KPI card, so it has no entry
  there yet.
- **Each list numbers from M-001.** `buildMemberReferences` is positional, so
  each page hands it its own choir's roster; PNK starts at M-001 rather than
  continuing AWS's sequence.
- **AWS-only pickers, with two deliberate exceptions.** Choir Suguan and
  Organist Suguan read `membersOf(members, 'aws')`; a PNK member must never
  appear in an AWS assignment picker. Koro Maker is the first exception: a Koro
  table arranges AWS and PNK singers together, so its pool (`availableMembers`,
  members plus trainees of both choirs) feeds the seats, fill actions and
  exports, and only the Members panel's AWS/PNK switch (AWS by default) scopes
  the list the user drags from. The second is the **Extra Occasion** makers
  (`ExtraOccasionSingleMaker`, `MultipleExtraOccasionPlanner`): they hand
  `AssignmentWorkspace` both choirs so one occasion sheet can print AWS and PNK
  singers together. PNK names are reachable only through the Available Members
  **Choir filter** (`AWS` default, `PNK`), drawn only while the pool holds more
  than one choir (`choirsPresent`), which is why the builder — an AWS-only pool
  — still shows no choir control. The same pooled list feeds the exports, so a
  PNK singer resolves to their full name on the sheet. The PNK Choir Suguan
  builder is not an exception: it is its own page (`pnk-suguan-builder`, with
  `pnk-suguan-history`) that reuses `SuguanBuilderPage` with `choir="pnk"`, so
  it reads only `membersOf(allMembers, 'pnk')` and its own `isPnkSuguan` pool
  for the builder and the Start / copy list. The two choirs stay sealed.
- **PNK Choir Suguan prints Girls and Boys side by side.** A PNK record is
  stored in the same `choir-suguan` store with `choir: 'pnk'` (absent = AWS) and
  optional `organistaAssignments` (organista + reserve per schedule, like an
  Extra Occasion's). For PNK only, `SuguanBuilderPage`, `AssignmentWorkspace`
  and `PreviewStep` keep both genders and narrow voices to `pnkVoiceOptions`,
  and the `DutyRolesPanel` organista picker appears (organist rows, not the AWS
  sheet's voice table). The sheet itself is isolated in `src/lib/pnkSuguanExport.ts`
  (`computePnkSuguanLayout`, `buildPnkSections`, `buildPnkOrganistRows`,
  `buildPnkOrganistRowsForSection`, `resolvePnkSectionSignatureNames`). Its
  format matches the reference PDF: two centred Times New Roman heading lines
  (`Pagsamba ng Kabataan` bold + `Suguan ng mga Mang-aawit` italic, 18 pt), a
  centred `PETSA : <date> - <weekday> <time>` line (12 pt, date bold `#EE0000`),
  and a six-column table `Blg. | Girls | Lagda ng Pagtanggap | Blg. | Boys |
  Lagda ng Pagtanggap` with a `#FFE599` header row (11 pt headers, 14 pt
  Girls/Boys), 14 pt names/numbers, independent 1-based numbering and blank rows
  to align. Column widths are 13.5 mm number / 23 mm signature per half. An
  `ORGANIST` section prints only for a page with assigned organists (never
  `BINHI`), and a 2x2 signature grid prints underlined 16 pt names over
  `OIC`, `OIC`, `Pangulong Mang-aawit` and `Destinado` (roles in reading order;
  there is no Tagapagturo field). PNK's Special Duties panel shows a second OIC
  picker (`oic-2`, per schedule) for the top-right OIC cell. The printed heading
  is not `PNK Choir Suguan`;
  `PNK_SHEET_TITLE` stays the internal/export filename label.
  **Each scheduled date is its own page** (`pageSections`
  maps every page to one schedule section; a monthly Suguan never mixes two
  dates or rosters on one page), while Girls and Boys stay side by side on that
  page. The administrative Pangulong Mang-aawit and OIC dropdowns draw from the
  **AWS Master List** (`pnkOfficerCandidates`; stored under the
  `pangulong-mang-aawit` / `oic` duty-role keys), and the ORGANIST section reads
  the organists assigned to that schedule (the AWS pool handed to
  `OrganistaAssignments`); a page with no assigned organist prints no section,
  matching the reference. Preview (`PnkSuguanSheetPage.tsx`), PDF
  (`pnkSuguanPdfExport.ts`, built-in jsPDF `times` font), Word
  (`pnkSuguanDocxExport.ts`) and Excel (`pnkSuguanExcel.ts`, one worksheet per
  scheduled date) all read that one layout. `suguanPdfExport.tsx`,
  `suguanDocxExport.ts` and `createSuguanExcelBlob` branch to it when
  `isPnkSuguan` is true.
- **PNK builder defaults and schedule detection.** A new PNK draft starts on
  Mixed Choir and offers only `Single Week` (`one-week`) or `One Month`
  (`one-month`) coverage. The anchor date (week start / month) auto-detects
  every occurrence of the PNK schedules in that window: the configured Settings
  schedules whose id, day or label names PNK (`PNK PASALAMAT` Sabado 9:00 AM,
  `PNK LINGGO` Linggo 8:00 AM in Supabase), falling back to those two defaults
  when Settings has no PNK row (`src/lib/pnkSchedules.ts`). The Schedules step
  then asks for a `Pagsasanay date` on each detected occurrence (stored as
  `SuguanScheduleSection.pagsasanayDate`); saving a PNK Suguan blocks until
  every schedule has one. There is no custom schedule button for PNK and the
  AWS `Midweek`/`Weekend`/`One week` templates stay untouched.
- **PNK has three voices, chosen by name from Settings.** A PNK member is one of
  the configured **Soprano 1, Soprano 2, or Alto**; `pnkVoiceOptions`
  (`src/lib/choirs.ts`) matches those names case- and punctuation-insensitively
  against `settingsStore.voices` and returns them in that order, so the ids stay
  Settings-generated. The PNK directory keeps its Voice Positions filter (desktop
  and mobile), its voice column/badge, and the member forms' voice picker, all
  narrowed to those three options. A new member defaults to the configured
  **Soprano 2** (`pnkVoicePositionId`), and a PNK record whose stored voice is
  not one of the three is seeded to that default. The roster importer applies the
  same narrowing, and the PDFs print the member's own voice through
  `masterListPdfVoice`; only a legacy record with a blank voice still prints the
  choir's Soprano 2. The AWS directory keeps the full configured voice list.
- **The membership filter is gone for both choirs.** The directory's second
  filter is Choir Positions only — no Membership heading, no Recently Added, no
  membership categories, on desktop and in the mobile Roles sheet. `quick` still
  exists in `MemberDirectoryFilters` (sorting by recently added and the pure
  filter logic use it), but no UI sets it any more; do not read that as an
  invitation to re-add the rows without asking.
- The desktop directory's filters are **single-choice Selects**, matching the
  Sort control: Voice Positions (AWS only) and Choir Positions each show the
  chosen name in the trigger, close when an entry is picked, and carry a
  disabled-when-empty `Clear` row that resets the filter. Picking a second entry
  replaces the first; the mobile filter dialogs still stage the edit and need
  "Apply Filters". Keep that difference.
- **Status is the KPI strip, not a control.** The Master List has no Status
  select and no Status chip; tapping Active or Inactive in the summary strip is
  the only status filter, so the toolbar does not repeat it. The strip is one
  bordered row of four tap targets (Members / Active / Inactive / Trainees),
  and the directory's actions (Add Member, Export) live in the page header
  rather than a separate row.
- **The directory is two choir sections, not one table.** Each of Women's and
  Men's Choir is its own card (desktop) or band plus cards (phones) with its own
  page cursor and a collapse toggle; there is no Gender column or badge, because
  the section header already names it. `MemberDirectoryTable` and
  `MobileChoirSection` both page with `paginate` per section, and a page-size
  change resets every section to page 1. **Clicking a row — or tapping a phone
  card — opens the member's edit form**, so the kebab is not the only way in;
  only a caller who can edit gets the clickable row, and the kebab's cell stops
  its own clicks and keydowns from reaching the row. The kebab
  (`MemberRowActions`) still carries Transfer out and Delete; do not restore the
  always-visible pencil/transfer/delete buttons.
- **Trainees mirrors that shape.** Its Women's/Men's sections are the same tinted
  band plus cards or table (`TraineeSection`), so the page has no gender segment
  filter and no Gender column. Attendance Sheet and Add Trainee live in the page
  header. Clicking a row or tapping a phone card opens the trainee edit form;
  the kebab (`TraineeRowActions`) keeps Promote/Restore, Transfer out, and
  Remove, and its cell stops events from opening Edit as well. The toolbar
  prints `12 trainees · 2 promoted`. The add/edit dialog mirrors the Master List
  member form: flat uppercase section labels, sentence-case field labels, and
  the same segmented Active/Inactive toggle.
- **Members History is one quiet list.** `MembersHistoryPage` has a single title
  (no eyebrow), desktop rows open the membership timeline on click and pair an
  eye button with one kebab (`HistoryRowActions`), and phone cards are tappable
  and carry only the status pill and kebab. Do not bring back the labelled View
  History/Restore/Delete action strip. The archive reads **newest activity first**:
  `sortMemberHistoryLatestFirst` orders by `memberLastActiveDateKey` descending
  (canonical `YYYY-MM-DD` keys compare lexicographically), with a name
  tie-break, after `filterMemberHistory` has run — do not re-sort the rows in
  the component.
- Duplicate detection is scoped to the choir being edited, and the roster
  import dialog asks which list the file lands in (switching pools clears the
  parsed names, because the duplicate flags were computed against the other
  list).
- The dashboard stays one page: AWS stats first, then a PNK row, and the
  sidebar's `OrganizationCard` counts AWS only. Memberships, duty roles, OIC,
  signatories, settings and permissions are shared. The backend scopes **rows,
  not tables**: migration `0017` derives a generated `choir` column on `members`
  and `trainees` (anything but `'pnk'` is AWS, mirroring `choirOf()`) and indexes
  it, while the add/edit/delete-members and manage-trainees policies stay shared
  across both lists. No separate PNK table, and no per-choir permission yet;
  `src/lib/choirScoping.test.ts` keeps the SQL derivation in step with
  `choirOf()`.
- `src/lib/choirs.test.ts` pins the default-AWS rule and the split;
  `memberStore.test.ts` pins that a PNK member never joins the AWS list and a
  promoted PNK trainee stays PNK.

### Membership model

`src/core/types/member.ts` defines four memberships in
`src/core/constants/memberMembership.ts` (`MEMBERSHIP_OPTIONS` /
`MEMBERSHIP_LABELS` / `MEMBERSHIP_SHORT_LABELS`): Mang-aawit, Organista,
Tagapagturo ng Awit, and Assistant Tagapagturo ng Awit. **The three
organist-family memberships are one category**: `isOrganistMembership()` marks
them, `memberRankIds()` (`src/lib/memberRanks.ts`) counts them as the configured
`Organista` rank, and `memberIsOrganist()` gates the Organist Suguan member
picker. **`memberIsOrganist(member, dutyRoles)` also accepts a member ranked with
the configured role the administrator named "Organista"** (`resolveOrganistaDutyRole`),
because a plain "Mang-aawit" can be given that rank in the directory and the
pickers, the printed organista rows and the Master List PDF's `Organists` count
must agree with it; every call site must pass `settingsStore.dutyRoles` or the
rank is invisible. The old `provisional` membership was removed in store version
4 and migrates to `regular`; anything that still reads
`membershipType === 'provisional'` is working on dead data.

**The configured Duty Roles are the single source of truth for choir ranks.**
`src/lib/memberRanks.ts` resolves a member's ranks from `assignedDutyRoleIds`
against the roles Settings holds; there is no built-in rank catalogue in code
(no `choirPositions.ts`, no `POSITION_LABELS`). The directory filter and its
counts, the Master List PDF sections/summary/Position column, the Pangulong
signature lookup, the OIC field, and the Attendance sheet all read
`memberRankIds` / `memberRankNames` / `countMembersByRank`. Ranks are matched by
**name** (case- and punctuation-insensitive, via `findDutyRoleByName`), because
roles created in Settings carry generated ids, so never compare against a fixed
role id. Two bridges keep older data visible: a stored legacy `ChoirPosition`
counts when a configured role carries the same name (`LEGACY_POSITION_RANK_NAMES`),
and an organist-family membership counts as the configured `Organista` rank. The
`ChoirPosition` type, the `Member.positions` field, and the stored OIC key
`'oic'` (`OIC_DUTY_ROLE_ID`, which is not a configured-role id) all stay for
reading saved data.

**Add Member and Add Trainee share one window.** `src/components/IdentityFormDialog.tsx`
draws the header, the quiet identity rail, the scrolling form column, and a
footer that states the outcome. The rail carries the live initials, name,
choir, membership, reference, voice, and a Member history row; the trainee rail
swaps that row for the training start, "Day N", and the promotion note. Below
`md` the rail is hidden: the member form keeps its own mobile dialog with a
full-width history row, and the trainee form stacks its sections. The history
row resolves the name being typed against the same choir, so a returning singer
can be inspected (and restored) before saving; it opens the existing
`MemberHistoryDialog` over the form instead of navigating to Members History. A
new member starts with the configured duty role named `Mang-aawit` selected
(`resolveMangAawitDutyRole`, matched by name); with no such role configured
nothing is preselected. The member history event stored as `joined` now prints
as **Transferred In** — the stored type is unchanged.

The member forms deliberately have no UI for privileges, Date Added, or Notes.
Status is the single Active/Inactive toggle, `dateAdded` is auto-set on add to a
PHT timestamp (`phtInstantISO`), and `positions` / `notes` are preserved
untouched on edit.

**A formal transfer moves the member off the Master List.** `transferMember`
appends a `transferred-out` event and sets `isActive: false` together;
`belongsInMasterList` in `src/lib/memberHistory.ts` is the predicate the
Master List page, its PDF export, and the Dashboard cards all narrow through,
so a transferred member is only reachable from the Members History page (which
has Restore). A plain deactivate keeps the member on the Master List with an
"Inactive" badge. `memberLifecycleStatus` lets `isActive` gate the derived
status for exactly this reason: a legacy profile's flag may have been flipped
before event tracking, so a stale `joined`/`returned` event must not read as
active. Do not re-derive lifecycle status from events alone.

**The Active/Inactive toggle is history too.** `updateMember` appends a
`deactivated` or `reactivated` event whenever the submitted `isActive` differs
from the stored one (saving an unrelated field sends the same flag and appends
nothing); `deactivateMember`/`reactivateMember` do the same. `memberInactivePeriods`
pairs those events into dated periods — a missing closing event is an ongoing
period (`to: null`), and a transfer-out, restore, or reactivation closes one.
The membership timeline shows the events, and the history dialog's "Inactive
history" card lists the periods or states "None recorded" when the member has
never been switched off.

The Special Duties panel (`DutyRolesPanel`) is a **fixed set of fields**, not one
picker per configured ranking: **Destinado** (a required plain-text field, with
no suggestions), the **Organista** picker when the caller passes an `organista`
config, and **OIC**. Pangulong Mang-aawit and Kalihim are read from the Master
List, and Mang-aawit is the plain-singer default, so none of them gets a picker.
The **OIC** field offers only active members the Master List marks with the OIC
ranking. The ranking's duty role is resolved by `resolveOicDutyRole` in
`src/core/constants/dutyRoles.ts` — a role the user named "OIC", because duty
roles created in Settings carry a generated id. Candidates are active members
whose ranks (`memberRankIds`) include that role's id, or who hold a legacy stored
`oic` position (the same rule the Master List PDF's OIC section uses); those
legacy members alone also keep the field visible when no OIC duty role is
configured. The panel always stores the chosen member under the canonical
`dutyRoleId: 'oic'`, which is what `suguanExport` and `extraOccasionData` key on
to suffix the printed row with ` - OIC`. **OIC is schedule-scoped; only
Destinado is global.** `AssignmentWorkspace` passes the active tab's
`scheduleId` / `scheduleLabel`, the panel reads and writes the OIC entry carrying
that `scheduleId`, and `buildSections` marks the member's row only on that
schedule — a different OIC per schedule is normal. A record saved before this
rule has one unscoped OIC entry; `createDraftFromSuguan` expands it onto the
schedules its holder actually serves (`expandOicDutyRoles`, falling back to the
first schedule), and both `buildSections` and `extraOccasionData` still print an
unscoped entry on every schedule until it is re-saved. **Destinado is
required**: both `saveBlockers` (Choir builder) and `validateOccasion` (Extra
Occasion) block save and export until it is filled.

**Blank write-in rows are opt-in.** The Suguan stores one count,
`Suguan.writeInRows` (`writeInRows` on the draft), and `buildSections` prints
that many empty numbered rows under **every** schedule; there is no automatic
two-row padding any more. The Assign step's `BlankRowsControl` (at the top of
the Assigned panel, in the spot the mobile voice-count chips used to occupy) is
an unchecked checkbox by default; checking it restores the last count (2 the
first time) and the number input is disabled and greyed while unchecked. The
count is clamped by `normalizeWriteInRows`/`MAX_WRITE_IN_ROWS` (0–20, garbage →
0), and an Extra Occasion always prints zero because `buildSections` forces it.
An empty roster therefore prints no phantom rows and gets no signature gap. The
Assigned panel's voice groups start **collapsed**; an officer expands the voice
whose names they want to see.

The Choir Suguan builder **never assigns the `organista` or
`organista-reserve` duty roles** — those duties belong to the Organist Suguan
feature, and the standard Choir Suguan sheet has no organista slot, so the
builder never passes the `organista` config. The Extra Occasion Suguan makers
do: the Organista picker renders **inside** the Special Duties panel
(`OrganistaAssignments.tsx`, reached through `AssignmentWorkspace`'s optional
`organista` prop) instead of a separate box, so organists are assigned in one
place. It is **two single-member fields** — Organista and Reserbang Organista —
for the occasion's single sheet section; there is no schedule picker (an Extra
Occasion always renders exactly one section) and each field replaces that role's
row, so the stored per-schedule row list holds at most one row per role.
`createDraftFromSuguan` keeps **only the stored OIC duty role** (`OIC_DUTY_ROLE_ID`)
and strips every other stored duty role on load/edit, so already-saved records
keep their data until re-saved. The configured roles themselves stay in Settings
for the Master List PDF's sections, which resolve through `memberRankIds`, not
the stored duty-role assignments.

**Assignment presets update in place.** A preset is loaded into the active
schedule only, so switching schedules clears the selection. Once one is loaded
the preset card offers **Update preset** — it overwrites that saved preset with
the current schedule's roster and the draft's duty roles through
`updatePreset`, keeping the preset's id and `createdAt` — beside **Save as new
preset**, with an amber "Changed" dot in the card header when the roster no
longer matches the loaded preset. Saving under a name that another preset
already uses is blocked inline (load it and update instead); an update may
rename itself but not collide with another preset. There is deliberately no
"copy from schedule" preset control; switch tabs instead.

`AssignmentWorkspace` has two layouts, chosen by its `layout` prop and not by a
fork: `builder` (the default) is the Choir Suguan wizard's step, with the
schedule tabs, a three-column grid, and the preset card above it; `occasion` is
what the Extra Occasion makers pass, because an occasion renders exactly one
sheet section on a full-width page. The occasion layout drops the schedule tabs
and the schedule-label meta, keeps one header row (title, count, a `Presets`
dropdown that loads/saves/deletes, and Clear), puts the two panels side by side,
and folds Special Duties underneath. The folded header states the Destinado
state, because Destinado is required to save and would otherwise be invisible.
`DutyRolesPanel`'s `wide` prop lays its fields out in two columns for that
full-width spot; the builder's narrow third column keeps the stacked default.

The occasion layout also **drops the mobile voice-balance chips**. The Assigned
panel already counts every voice group, and on a phone the chip row was the same
numbers twice. The builder's mobile step keeps them.

**"Add members" is a floating window, not a bottom sheet.** It is a `Dialog` with
a fixed `h-[32rem] max-h-[85dvh]`, opened from the mobile Add Members button of
both layouts. A sheet sizes itself to its content, so a short result list left it
hugging the screen's bottom edge, where the mobile nav bar crowded the rows; a
centred window is always fully visible. It stays open as members are added, and
the builder's desktop step does not use it — there the Available Members panel
adds on its own `+`.

**"How do you want to start?" is the same floating window on phones.**
`StartModeDialog` renders one `Dialog` at every width rather than a `Sheet` under
a breakpoint: its option cards and scrollable copy list read better centred and
fully visible than pinned to the bottom edge under the mobile nav bar. Keep the
mobile branch's padding (the drag handle is gone; the header carries its own close
button) in step with the desktop one.

**The other form overlays are floating cards too.** The trainee form, trainee
transfer, member transfer/restore, and the membership timeline all render one
centred `Dialog` at every width. Their bottom-sheet twins and the `useIsMobile`
branches that chose between them were removed on purpose; a phone overlay stays
a card and never becomes a full-page takeover. Do not reintroduce a `Sheet`
variant of any of these.

**The Extra Occasion form folds on phones.** `ExtraOccasionOccasionForm` renders
two `DisclosureSection`s under `lg` — "Occasion details" (name, choir, time,
service type, locale, signatories) and "Pagsasanay & Pagtupad" — each closed by
default, and the same fields as two open columns from `lg` up. One definition per
field (`occasionNameField`, `choirField`, …) is composed into both arrangements,
so a new field lands in both. Each folded row carries a `summary`: what the group
holds, or, in amber, the one thing still blocking a save ("Service type
required", "Pagsasanay date and Pagtupad date required"). The point is that a
phone opens on the roster instead of six cards of setup, and never has to scroll
past the fields to reach the members or the export buttons.

**A saved Extra Occasion is labelled by its Occasion name.** Suguan History's
"Service" column, its search text, and the detail header all read
`extraOccasionRecordLabel` (`extraOccasionData.ts`), which returns the name typed
into "Occasion name" and falls back to `Extra Occasion Suguan` when that field is
blank — the record is stored under the generic name, so without this a record the
user called "Wedding" would read back as the generic one. The Service filter's
"Extra Occasion Suguan" option stays generic on purpose; export filenames lead
with the occasion's Pagtupad date and its name (see "Export file naming").

**A fold is one card, not a row plus a box.** `DisclosureSection`
(`src/components/DisclosureSection.tsx`) draws the border around the trigger row
*and* the body it reveals, so opening a row reads as the row unfolding rather
than a second container appearing underneath. Its chevron always sits at the
row's right edge (a `Button` wraps its children, so `justify-between` on it never
put it there), and the body brings its own padding. Every disclosure on the Extra
Occasion screens is one: the two folds, the Document setup row, and the
workspace's Special Duties row, whose `DutyRolesPanel` drops its own chrome with
`flat` so the panel does not sit in a card inside a card. A body of `FieldCard`s
uses `FieldCardList` — the divided column without the card — for the same reason.

`DisclosureButton` is the older, looser variant: a bare trigger whose body the
caller lays out below it. It still dresses the Choir builder's Document setup and
Margins & scaling rows and the Organist maker's Coverage and Document setup rows,
which keep their `mt-4` body. Do not reach for it on the occasion screens.

The two makers' export rows are a three-column grid of short buttons (`PDF`,
`Excel`, `Word`) below `sm`/`lg`, with the `Export ` prefix in a
`hidden …:inline` span, because three labelled buttons wrapped to two rows at
390px.

## Sidebar

`src/components/ui/sidebar.tsx` was deleted. Its state model (`collapsible =
"offcanvas" | "icon" | "none"`, a `document.cookie` flag, a hover rail, an
`inset` variant) does not match how this app collapses, and leaving a second
competing sidebar primitive in `ui/` invites reintroducing it. Do not re-add it.

The sidebar is composed from `src/components/sidebar/`, not one file:
`SidebarShell` (the card), `SidebarBody` (the shared scroll region), and
`SidebarHeader`, `SidebarSection`, `SidebarItem`, `ThemeToggle`,
`SidebarFooter`, `OrganizationCard`.
`src/components/AppSidebar.tsx` is only the desktop-or-drawer switch.

There is deliberately **no sidebar search**. `SidebarSearch` and the
`filterNavItems` / `filteredNavGroups` helpers were removed: the member
directory already owns search and filters in `MasterListPage`, and a second
global search in the nav was a shortcut to the same pages rather than a
distinct feature. Do not reintroduce one without asking.

**`SidebarBody` is the reason the two layouts agree.** Desktop and mobile render
the same body with a different `collapsed` value, so a change to nav or the
search box lands in both. Do not fork the two.

Two independent states, deliberately:

| State | Width | Persisted |
| --- | --- | --- |
| `isNavigationOpen` | 0 when false, else below | no — defaults to `window.innerWidth >= 768` |
| `isSidebarExpanded` | 72px collapsed, 260px expanded | yes, `localStorage.sidebarExpanded` |

Geometry lives in `SIDEBAR_WIDTH` / `SIDEBAR_METRICS` in
`src/lib/sidebarNav.ts`, and `sidebarNav.test.ts` pins it.

Rules that are easy to break:

- **The width animation is CSS only.** `transition-all duration-300 ease-in-out`
  on the card. Do not add a JS tween.
- **The 16px outer inset lives on the `Layout` wrapper (`flex gap-4 p-4`), not on
  the sidebar.** The card and the content therefore share one gutter, and
  `<main>` stays a full-bleed page with no rounding, border, or shadow. Do not
  add a margin to `main` as well; two insets is what made this look cramped.
  The panel is full-height and full-bleed with a right divider, still in normal
  flow so it pushes content — there is no desktop overlay. Mobile is the only
  overlay, a Radix `Sheet`. It has **no margin, no gutter, no rounded corners, and
  no drop shadow**. Insetting it and rounding the corners turns the sidebar into
  a small detached panel floating inside the app, which is the one look to avoid;
  `Layout` uses a plain `flex` row with no `gap` or `padding` for the same reason.
  Do not reintroduce a floating card here.
- **`dvh`, not `vh`, on the card height.** A `100vh` card overflows once a mobile
  URL bar or desktop zoom shrinks the visible viewport.
- **Internal insets are per element, never nested.** `SidebarBody` has no
  horizontal padding; the header uses `px-5`, `SidebarSection` uses `px-1` on
  its rows, and the footer and org card use `px-1`. Adding padding to the body
  as well stacks insets and undoes the breathing room.
- **The active pill stops 4px short of the card edge** because
  `SidebarSection` insets its rows by `px-1`, not because the button is narrower.
- **The nav row is a fixed 44px in both states** (`grid h-11 place-items-center`
  wrapping a 38px expanded pill or a 44px collapsed tile). If the row itself
  resizes, every item below shifts by 6px during the collapse and the list
  visibly shuffles. `SIDEBAR_METRICS` is tested for exactly this.
- **Labels fade with `max-w-0` + `opacity-0`, not unmounting**, and every one
  needs `overflow-hidden` or it still reserves width while invisible. Section
  headings animate `grid-template-rows` `1fr`→`0fr` so rows below slide rather
  than snap.
- **A click on the collapsed rail expands first, then navigates** (`SidebarItem`).
  Navigating without the label on screen leaves the user unable to tell where
  they landed. The collapsed search button expands for the same reason.
- **Tooltips are collapsed-only with a 600ms `delayDuration`.** Shorter and they
  flash while the pointer crosses the list.
- The hidden card is `inert`, not just `w-0`. A zero-width clipped aside is still
  in the tab order and the accessibility tree.
- Timings are load-bearing: 300ms for width and labels, 150ms for item hover,
  600ms for tooltip delay. `motion-reduce:transition-none` is on every animated
  element.

`sidebarNav.test.ts` asserts that every `Page` has exactly one nav entry, so
adding a page without a nav item fails the build rather than silently dropping
the row.

`src/components/ui/sheet.tsx` grew an `overlayClassName` prop so a caller can
match the overlay fade to the panel slide. The nav drawer uses it for 300ms.

## Theming is `next-themes`, and it toggles the whole app

`next-themes` was already a dependency and `ui/sonner.tsx` already called
`useTheme()`, but **no provider was ever mounted**, so that call was reading a
default-constructed context. `src/components/sidebar/ThemeProvider.tsx` is now
mounted in `App.tsx` and wraps everything, including `AuthPage`.

Three decisions are fixed there, so do not repeat them at call sites:

- `attribute="class"` toggles `.dark` on `<html>`, which is what
  `@custom-variant dark (&:where(.dark, .dark *))` in `index.css` matches.
- `defaultTheme="light"` plus `enableSystem` is what makes the first load default
  to light mode. An explicit choice is stored and wins afterwards. **Do not
  hand-roll a second theme store or read `localStorage.theme` directly.**
- `storageKey="choir-theme"` matches the `choir-` prefix. next-themes would
  otherwise claim the bare `theme` key.

`ThemeToggle` reads `resolvedTheme`, not `theme`. `theme` can report the literal
string `"system"` (and defaults to `"light"` before the user chooses), and there
is no sun glyph for `"system"`; `resolvedTheme` is the one that is actually
applied.

**The toggle is app-wide, not sidebar-only.** Every `.dark` block in
`index.css` already existed, so this mainly means previously unreachable dark
tokens are now reachable. If you restyle the sidebar, check it in both themes —
a token defined only under `:root` silently becomes light-on-light in dark mode.

The sidebar has its own neutral scale rather than reusing `--background`:
`--sidebar`, `--sidebar-foreground`, `--sidebar-secondary`, `--sidebar-muted`,
`--sidebar-border`, `--sidebar-hover`, `--sidebar-active`,
`--sidebar-search`, `--sidebar-org`, `--sidebar-org-border`, plus
`--app-background` for the backdrop behind the card. Shadows are
`--shadow-sidebar-card` and `--shadow-nav-active`, consumed as
`shadow-[var(--shadow-…)]` so one token switches value per theme.

`--brand-gold` is a brand highlight only, currently the rule under the wordmark.
It must never colour a nav row, a button, or a state.

## Sign-in is server-backed (Supabase Auth)

`App.tsx` renders `features/auth/AuthPage.tsx` instead of `Layout` until
`authStore.currentAccountId` is set, and holds a `AuthLoading` view while
`authStore.initializing` is true so a reload with a valid session never flashes
the sign-in form. There is no router, so the sign-in screen is the whole
pre-shell UI; it is sign-in only (public registration was removed with the swap).

**Login accepts a username or an email, but Supabase Auth keys on email.** An
admin-created account carries the Create User form's Email field as its GoTrue
identity — a real address like `juan@example.com`, not necessarily a synthetic
one — so a username is resolved through `resolve_login_email(p_username)`
(migration `0015`) before sign-in, falling back to the synthetic
`<username>@choir.local` when it finds no account (`resolveSignInAddress` in
`src/lib/authIdentity.ts`). That function reads `auth.users.email` rather than
`profiles.email`, because the Administration screen edits the profile's display
email without touching the GoTrue identity; only `auth.users` is what
`signInWithPassword` checks. The seeded backstop Admin is `admin` / `admin1234`
→ `admin@choir.local`. `supabase-js` persists the session itself; the app stores
no password material.

Rules if you touch it:

- Keep username/password rules in `src/lib/credentials.ts`, not in the
  component. `AuthPage` renders the `FieldProblem[]` those validators return; do
  not re-check a rule locally or the two will drift. Its hashing helpers
  (`hashPassword`/`verifyPassword`/`sha256Hex`) are now **unused by the app** but
  still pinned by `credentials.test.ts`; do not reintroduce client-side hashing.
- Never log, toast, or render a password. Every password field is
  `src/components/PasswordInput.tsx` (an `Input` with the show/hide toggle), so
  the eye button lives in one place — do not hand-roll another one.
- `signIn` resolves the identifier with `resolveSignInAddress`, then calls
  `supabase.auth.signInWithPassword`, refuses a
  profile whose `status` is not `active` (and signs straight back out), and
  returns the same message for an unknown username and a wrong password. Do not
  "helpfully" split those cases.
- `resolve_login_email` is the one `anon`-executable surface over `profiles`
  (it runs before a session exists). It returns a single address for an exact
  username, and NULL both for an unknown username and for an account without an
  email, so it is not a list endpoint. If that exposure is ever unacceptable,
  move every account's Auth identity onto the synthetic address and drop it.
- `authStore.initialize()` restores the Supabase session once on load (memoised
  so StrictMode's double mount is harmless), refetches `public.profiles` into
  `accounts`, and subscribes to `onAuthStateChange` to clear the current account
  when the session ends.
- The rest of the app still reads `accounts` + `currentAccountId` synchronously,
  so `usePermissions` and the member-store admin checks did not change.
- **Admin account/role mutations are server-backed** (see the backend section):
  `createManagedAccount`, `resetManagedPassword`, the role methods, and the
  account-metadata/status path call `src/api/admin.ts` (Phase 5 RPCs + the
  `admin` Edge Function) and return `FieldProblem[]` on failure. Only
  `terminateManagedSession` still returns a "temporarily unavailable" problem
  and its button stays disabled (`AdminManagement.tsx` `SESSIONS_READ_ONLY`);
  audit logs and login history are now server-backed (Phase 5d).
- `changeOwnPassword` calls `supabase.auth.updateUser({ password })` then the
  narrow `public.mark_password_changed()` RPC (migration `0004`) to clear the
  profile's `must_change_password` flag, because RLS otherwise blocks the client
  from writing `profiles`.

## Feature map

Twelve features under `src/features/`. Only the imports below cross feature
boundaries, so a change in one feature rarely reaches another.

- **auth** — `AuthPage.tsx`, the pre-shell sign-in screen, plus
  `PasswordChangePage.tsx` for a forced/self-service password change. Bypasses
  `Layout`; see the sign-in section above.
- **dashboard** — `DashboardPage.tsx`, read-only summaries.
- **master-list** — members and trainees. The largest feature. Directory table
  and mobile cards, roster import, and CSV/Excel/Word/PDF export.
  `MasterListPage.tsx` owns the filters; child components receive
  `members`, `references`, and `sort` as props. Attendance is no longer a tab
  here; it is its own page (see **attendance** below).
  The **PDF and Word Master List** open on a title page, then a table of
  contents, then the Master List Summary on page 3, then the roster. The
  summary table is the same one in both renderers and always sits directly
  after the contents rather than on the last page. The inactive quick-reference
  tables come from
  `inactiveMasterListPdfSections` (`masterListPdfData.ts`): Inactive Women and
  Inactive Men (Babae/Lalaki for PNK) by name, plus one Inactive Nagsasanay
  table, appended after the roster while the main sections still list everyone.
  The PDF fills the reserved contents page after drawing every table, so it
  prints real page numbers; Word writes a PAGEREF field per section against a
  bookmark on the section's title row and relies on the document's
  `updateFields`, the same mechanism as the Page X of Y footer. Spreadsheet
  export stays on `groupMasterListPdfSections` alone, so CSV/XLSX never
  duplicates the inactive rows.
- **attendance** — one choir's attendance library and marking workspace.
  `AttendancePage({ choir })` is mounted twice, exactly like `MasterListPage`:
  the `attendance` (AWS) and `pnk-attendance` (PNK) pages, listed inside their
  choir groups in the sidebar and gated on `view-master-list`. The page reads
  only its own choir's roster, lists only that choir's sheets, and stamps every
  new sheet with that choir. Opening a sheet swaps the library for
  `AttendanceRecordView`; the back button, unmount, a sheet switch, and an
  export all flush pending marks first. Marking auto-saves 600 ms after the
  last tick (`AUTO_SAVE_DELAY_MS`), so a burst collapses into one
  `attendanceStore.updatePresent` write; the manual Save buttons stay as an
  immediate flush. A failed write rolls back through `writeThrough`, toasts,
  and latches the draft (`saveFailed`) so auto-save does not retry-loop against
  the same rejected payload — the next edit or a manual Save clears the latch.
  Creating and marking need `edit-members`; opening and exporting also accept
  `export-documents` (the `attendance_sheets` RLS insert policy). The
  create-sheet dialog (`AttendanceDialog`) reuses the Suguan
  `DocumentSetupStep` (paper, orientation, margins, scaling, font size, table
  spacing) and hands the format to the renderers
  (`attendancePdf.ts` / `attendanceWord.ts`) as `AttendanceSheetOptions.docFormat`;
  the free geometry helpers live in `attendanceSheet.ts`, so change one
  renderer only alongside the other. Attendance's Normal name size is 9 pt (not
  the Suguan preset's 11 pt), dates and "Lagda" share one tight 36 pt header
  row, and the separated Babae / Lalaki sheets are an AWS-only checkbox that is
  off by default — PNK stays one Babae/Lalaki sheet. **Every attendance sheet
  prints the "Naghanda:" Pangulong Mang-aawit signature block, PNK included,
  and the signatory is detected from the active Pangulong Mang-aawit in the AWS
  Master List** (`attendanceSignatory.ts` / `activePangulongMembers`): PNK's
  Master List has no rank sections, so PNK sheets read the AWS list rather than
  the PNK roster. The dialog's signatory field is a type-or-pick input: the
  detected AWS Pangulong Mang-aawit is prefilled when there is exactly one, the
  AWS candidates are suggestions, and a manually typed name is accepted too, so
  a sheet can still be signed when detection finds nobody. Sheets saved before
  this rule fall back to the detected AWS signatory at export;
  both `attendancePdf.ts` and `attendanceWord.ts` reserve the signature space
  for PNK too.
- **Attendance sheets are editable after they are created.** The same
  `AttendanceDialog` is the edit window: pass it a `sheet` and it opens on that
  sheet's own settings (title, dates, grouping, trainees, separate sheets,
  name order, Pangulong, document setup) with a **Save changes** footer instead
  of the two export buttons. `attendanceStore.updateSheet` rewrites those
  settings in place, keeps `id`/`createdAt`/`createdBy`/`lastExportedAt` and the
  marks, and drops the marks of a date the sheet no longer asks about
  (`pruneAttendancePresent`, which `AttendanceRecordView` also uses so a removed
  date cannot be saved back). Entry points are **Edit sheet** in the record view
  and **Edit sheet** in the library row's kebab; both need `edit-members`.
  `AttendancePage` keys the edit dialog by sheet id, so reopening it always
  seeds from the saved copy rather than a stale draft.
- **The printed dates line collapses consecutive days into ranges.**
  `formatAttendanceDateSummary` (`attendanceSheet.ts`) prints a straight week as
  `December 6-11, 2026` and separate stretches as
  `December 6-9, and 12-13, 2026` (the last run carries the "and") instead of
  listing every day. Months never merge into one range: each month group dates
  its own year, and a sheet that crosses a month boundary joins the groups with
  a semicolon.
- **members-history** — the per-choir archive: compact rows, the membership
  timeline dialog, and the shared transfer/restore dialogs.
- **suguan-builder** — the multi-step Suguan sheet. Steps are defined in
  `builderState.ts` (`BUILDER_STEPS`). The pipeline is
  `CoverageStep` → `DocumentSetupStep` → `SchedulesStep` →
  `AssignmentWorkspace` → `PreviewStep`.
- **extra-occasion-suguan** — independent special-occasion sheet generator.
  It reuses the Choir Suguan schedule and assignment UI and adapts its custom
  Pagsasanay/Pagtupad dates, column labels, signatory toggles, and optional
  Organista assignments into the shared Choir Suguan preview and PDF/Excel/Word
  renderers. It uses the reference PDF's Book Antiqua face, heading above the
  table, and larger left-aligned voice labels while retaining shared table
  geometry and colors. Records save through
  `suguanStore` into Suguan History with their custom settings, where they can
  be previewed, re-exported, edited in this maker, and deleted.
- **suguan-history** — saved Suguan list and detail view. A row is the click
  target for its detail on desktop and phone (Enter/Space on a focused row),
  exactly like a Master List row; the checkbox cell and the action cell stop
  their own clicks and keydowns so selecting or opening a menu never navigates.
  Choir and Organist rows carry the same action set: Edit (pencil, `edit-suguan`),
  View (eye), and a kebab with the exports (`export-documents`) and Delete
  (`delete-suguan`). A Suguan's detail screen adds **Save as new**
  (`create-suguan`) beside Edit: it opens the Choir builder or the Extra
  Occasion maker seeded from the viewed record but detached from it, so Save
  creates another history entry and leaves the original untouched. Editing an Organist record calls
  `navStore.editOrganistaSuguan`, which seeds the maker from the saved record
  (`organistaSuguanId`), turns Save into `organistaSuguanStore.updateRecord`
  (id and `createdAt` preserved, `updatedAt` moves), and returns to history
  afterwards. Organist view still follows the eye's `export-documents` gate.
- **trainees** — the trainee list (choir section cards, row kebabs), the
  attendance-sheet dialog, and trainee-only add/edit and transfer forms.
- **settings** — reference list management, backup export/import.

`src/features/suguan-builder/builderState.ts` is the pattern to copy: draft
state, pure transforms, and step metadata with no React inside. Prefer adding
pure functions there over growing a step component.

### Choir Suguan step 1 is one card of fields

`CoverageStep` owns the whole of step 1 — service type, coverage,
Pagsasanay/Pagtupad, choir, and the folded `DocumentSetupStep` — and brings its
own card chrome: one `FieldCardGroup` plus one `DisclosureSection`, so
`SuguanBuilderPage` must not wrap it in a second card. The page header is only
the title, `{title} · {subtitle}` (a new Suguan, or the date being edited), and
the actions: the step count is already in the stepper and the choir in its own
field, so repeating them there was the clutter that got removed. The schedule
badge is hidden on step 1, where it could only read "No schedule", and the
disabled Next carries a `title` instead of a visible sentence.

The coverage choices are named ("Midweek", "Weekend", "One week") and nothing
explains them: the line under the row reads back the schedules that coverage
covers, from `worshipDayName` and `schedulesForTemplate` (or every worship day
for One Week), so a time the admin edited in Settings shows as it is. Do not
hardcode a schedule string here — that is what the read-back is for. The
Pagsasanay/Pagtupad columns the sheet will print are chips under the dates they
come from, not a section of their own.

## Roster import and export

`src/lib/export.ts` writes the CSV and XLSX files. `src/lib/rosterImport.ts`
reads the roster PDF. `src/lib/spreadsheetImport.ts` reads the CSV and Excel
files that `export.ts` produces, so the Import Roster dialog round-trips an
export. When you change one side, change the other:

- Export headers are `MEMBER_EXPORT_HEADERS` / `TRAINEE_EXPORT_HEADERS`.
  A trainee export has no Membership Type or Positions column, and that absence
  is how the importer detects trainee sheets. Preserve it.
- `positionSummary` writes labels joined with `", "`, using `—` for none.
  `resolvePositions` in `spreadsheetImport.ts` is the inverse.
- The importer is deliberately forgiving of hand-edits: headers match on a
  normalised key, title rows above the header are skipped, voice sections
  resolve by id, full name, or short name, and unreadable values fall back
  rather than dropping the row. Keep it that way.

## Export file naming and the export preview gate

Every feature that downloads a file uses one naming convention and one confirm
gate, so a download never happens with a surprise filename.

**Naming.** `{Document Name} - {YYYYMMDD}_{hh-mmAMPM}.{extension}`, e.g.
`Women Choir Suguan - Midweek - Pagsamba - 20261008_07-00PM.pdf`. The document
name leads because it is what the user recognises in a download folder; the
timestamp only disambiguates two exports of the same document and therefore
comes last. The timestamp comes from `filenameTimestampPHT()` in
`src/lib/phDate.ts` (Philippine time, 12-hour clock, underscore between date
and time). All naming helpers live in `src/lib/exportNaming.ts` and are covered
by `exportNaming.test.ts`:

- `exportFileName(name, ext)` builds the whole string and sanitises the
  document name through `sanitizeExportName`, which removes the characters a
  file system rejects (`<>:"/\|?*`). **Never build a filename alongside it with
  a hand-rolled stamp or a raw `.replace`.** A name states the module that
  exports it, and tags the choir wherever both choirs can export the same kind
  of document.
- Choir Suguan (`suguanFileName` in `src/lib/suguanUtils.ts`, shared by every
  Suguan renderer and by Suguan History) is `{Women|Men|Mixed} Choir Suguan`,
  then the coverage token from `coverageExportLabel` — `Midweek`, `Weekend`, or
  `One Week` — when the record has a coverage template (legacy records without
  one simply omit it), then ` - {Service}` when the service type is known. A
  PNK record leads with `PNK Choir Suguan` instead of the gender word:
  `PNK Choir Suguan - One Week - Pagsamba - …`.
- Extra Occasion names lead with the Pagtupad date in `Dec 12, 2026` form:
  `Dec 12, 2026 Wedding Suguan` (blank name → `Dec 12, 2026 Extra Occasion
  Suguan`; no date → prefix omitted). `extraOccasionExportDocumentName`
  takes the date, and every caller passes the Pagtupad column's date when it
  is enabled — the live makers pass `state.pagtupad.date`, saved records pass
  `suguan.pagtupadDate`.
- Attendance is `{AWS|PNK} Attendance - {Sheet title}` (blank title leaves the
  choir tag) via `attendanceExportDocumentName`; the trainee/Nagsasanay sheet
  is `{AWS|PNK} Nagsasanay Attendance` via
  `traineeAttendanceExportDocumentName`.
- Koro exports are `Koro Seating - {Title}` and `Koro Suguan - {Title}` via
  `koroExportDocumentName`, in both the maker and the renderers' fallbacks.
- The Master List is `{AWS|PNK} {Women Choir|Men Choir }Master List` (the gender
  tag follows the filter via `masterListExportDocumentName`; the PDF is the
  whole choir). The Settings screen's separate PDF covers both choirs at once,
  so its name is `All Choirs Master List`. The backup is `Inc Choir Backup`.
  **Organist Suguan is not gender-specific** and stays a plain
  `Organist Suguan`. `Trainees List`, `Members History`, and `Audit Logs`
  names exist as conventions for future features — do not build new export UIs
  for them without asking.

**Preview gate.** Do not call a download from a button. Every export surface
renders `ExportPreviewDialog` through the `useExportPreview` hook
(`src/hooks/useExportPreview.tsx`): build the filename first, pass it plus the
real download action to `requestExport`, and only the user's confirm runs the
download. Export functions (`exportSuguanPdf`, `exportSuguanExcel`,
`exportMasterListPdf`, `exportKoroTablePdf`, `exportKoroAsSuguanPdf`) take an
optional trailing `filename` so the saved file is exactly the string the user
confirmed — the preview never shows one name while the browser saves another.
The Master List PDF setup dialog closes before the preview opens (`setPdfSetupOpen(false)`
inside the `onExport` handler) so the two dialogs are never open at once.

## Conventions

- Path alias is `@/` for `src/`. No relative imports that climb out of a folder.
- Match the surrounding file's style. The codebase uses no semicolons, single
  quotes, and two-space indent.
- Prefer a data-driven render over a hardcoded block when a list already exists,
  which is why `SettingsList.tsx` takes a `ReferenceField[]` and renders all
  three reference lists from one component (it replaced `ListEditor.tsx`).
  A list also carries its own validation: `referenceProblem` in
  `settingsList.ts` decides whether a save is legal, on both breakpoints.
- UI primitives are shadcn-style components in `src/components/ui/`. Add to
  them rather than hand-rolling a new primitive, and reuse
  `Popover` + `Command` for anything searchable. `tw-animate-css` supplies the
  animations.
- `FieldCard` / `FieldCardGroup` in `src/components/FieldCard.tsx` are the
  app-level *composition* for a labelled field: a tinted icon badge, the label
  (with `required` appending the red marker), then the control. They render the
  card chrome themselves, so a host must not wrap a form built from them in a
  second card. `required` is for a field the save gate actually blocks — never
  mark a field the user can leave blank.
- Never nest a Radix `Select` portal inside another portal; use a text field or
  a segmented toggle.
- Icons come from `lucide-react`. There is also a stray `cn` package in
  `dependencies`; the app uses `@/lib/utils` and ignores it.
- Do not add dependencies without asking.

## Things that will bite you

- `AssignmentWorkspace.tsx` is 1740 lines and holds five inline components
  (`PanelShell`, `EmptyState`, `VoiceGroupHeader`, `MemberAvatar`,
  `AssignmentRow`), but only 6 `useState` calls and a four-field props
  interface. `MasterListPage.tsx` is 1130 lines with 3 `useState` calls and takes
  no props. These files are long because logic is colocated, not because props
  sprawl. Touching one means reading the whole file; extract rather than append.
  Re-measure before quoting these numbers again; they drift as code changes.
- `src/core/types/suguan.ts` is imported by 36 files and
  `core/types/member.ts` by 30. A change to either is a wide change. Prefer
  adding optional fields to a type over changing an existing one.
- `settingsStore` is imported by 24 files across features. Changing what a
  stored item means affects the builder's schedule step, not just Settings.
- `SuguanSheetPage.tsx` and `suguanPdfExport.tsx` each switch over block kinds.
  Keep those switches exhaustive with a `never` guard, so a new block kind fails
  typecheck instead of rendering nothing.
- `npm run lint` emits about eight pre-existing `react(only-export-components)`
  and `react(set-state-in-effect)` warnings, mostly in `src/components/ui/*` and
  the three form dialogs. They are not regressions. Do not chase them, and do
  not let one hide a real error behind it.

## Known limitations worth knowing before you "fix" them

These are pinned by tests that assert current behaviour. Change the code only if
you also update the test, and only if the user asked for the change.

- **Roster PDF: leader rows with a banned role marker are dropped.**
  `looksLikeName` rejects any line containing a `BANNED_NAME_TOKENS` entry, and
  ten of the eleven `ROLE_MARKERS` are in that set (`PANGULONG`, `ORGANISTA`,
  `LEAD`, `OIC`, `PNK`, `TSV`, `ATPA`, `MANG-AAWIT`, `KATUWANG`, `NAGBABALIK`).
  The check runs before `stripRoleSuffix`, so a leader line such as
  `Dela Cruz, Juan PANGULONG` loses the whole row instead of importing with the
  role in notes. Only `KALIHIM` currently survives. The fix is to let the
  `leaders` and `organista` sections bypass the banned-token check, since there
  a trailing uppercase word is known to be a role.
  See `src/lib/rosterImport.test.ts`.
- **Roster PDF: middle-name initials are stripped.** A single-letter token in a
  row is treated as a stray role-column marker and removed, so `Lyka D.` imports
  as `Lyka`.
- **`normalizeNameKey` does not normalise interior whitespace**, because
  `.trim()` runs once on the joined `last|first` string. Currently latent: name
  splitting filters empty tokens first.
- **Roster notes flatten punctuation.** `cleanNote` turns hyphens and en/em
  dashes into spaces, so `BALIK-TUNGKULIN` is stored as `Balik Tungkulin`.
- **Excel import reads only the first worksheet.** There is no sheet picker.
