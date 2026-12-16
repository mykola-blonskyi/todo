# Business Rules

See [domain-model.md](domain-model.md) for entity definitions and [glossary.md](glossary.md) for
terminology.

## Rule 1 — Anyone login admits can use todolist

The `todolist` client at login is open-registration (ADR-019): a first sign-in by anyone who is not
`blocked` records their `client_members` grant, with no owner approval. login still decides before it
issues a token, so a valid todolist session already implies the grant. A `blocked` User is refused
here and at every other client.

---

## Rule 2 — Only Owner manages Task content

Only a List's Owner may create, edit, delete, or reorder Tasks, and only the Owner may edit or
delete the List itself. Collaborators may only toggle a Task's `done` flag and add Comments.

---

## Rule 3 — Only Owner invites; only the invitee responds

Only a List's Owner may create a ListShare (invite someone). Only the invited User may transition
their own ListShare from `pending` to `accepted` or `declined`. Collaborators may never re-share a
List to a third party.

---

## Rule 4 — Invitations go to an exact email address

An Owner invites by typing a full email address. There is no search and no directory of Users. The
address does not have to be registered: the invitation waits, and appears when someone signs in with
that address. todolist sends no email about it (Rule 7).

The Owner gets the same response and sees the same pending entry, the address alone, whether or not
the address is registered. Name and image appear only after the invitee accepts.

Once declined, that person cannot be invited to the same List or ListTemplate again, and the Owner
cannot clear the refusal by removing the entry. An Owner may not invite their own address.

---

## Rule 5 — Preferences are per-User, not per-List

Theme and locale are properties of a User's own profile, independent of which Lists they own or
collaborate on. There is no per-List theme override.

---

## Rule 6 — Comments are annotation only

Comments (task-level or list-level) never grant edit rights over the thing they're attached to.
A Collaborator's Comment on a Task does not let them change that Task's title, due date, or
`done` state through any means other than the explicit toggle allowed by Rule 2.

---

## Rule 7 — Notifications are in-app and pull-based only

There is no email, push, or real-time delivery for share invites or new Comments. A pending
ListShare surfaces the next time the invitee opens todolist; a new Comment is visible the next time
anyone views that Task/List. (A Telegram-bot notification channel is a possible future addition —
see [plans/backlog.md](../plans/backlog.md) — not built in the initial version.)

---

## Rule 8 — Calendar sync is opt-in, one-way, and per-user

A List only participates in Calendar sync once it has a due date, and only for Users who explicitly
trigger a sync for that List — never automatically, and never by default for either the Owner or a
Collaborator. Sync is List-level: one Calendar event per (User, List), not per Task (ADR-015) — its
description lists every Task as a checklist (done/not-done marker), so per-Task state is visible
without per-Task events. Sync is one-way (todolist → Google Calendar); todolist never reads back
edits made directly in Google Calendar. The Owner's and each Collaborator's synced copies are
independent events in independent calendars (see **CalendarSync**, one row per user per List).

---

## Rule 9 — Retired

Previously: "completing a synced Task deletes its calendar event" — this assumed per-Task sync.
Retired by ADR-015 (List-level sync): Task completion has no automatic effect on the List's Calendar
event. The event only changes on an explicit re-sync (which refreshes the checklist to show current
done/not-done state) or gets removed via Rule 10's List-deletion/collaborator-removal cascade.

---

## Rule 10 — Deleting a List or removing a Collaborator cleans up their calendar event

- Deleting a List cascades to its Tasks, Comments, and ListShares, and best-effort deletes the
  synced Calendar event for every User (Owner and all Collaborators) who had synced that List.
- Removing a Collaborator (by the Owner) or a Collaborator leaving voluntarily deletes their
  ListShare and best-effort deletes only *their own* synced Calendar event for that List — other
  Users' synced events are untouched.
- Both are best-effort: a failed Google API call is logged, not treated as a failure of the
  deletion/removal itself.
- Deleting several Lists at once applies this rule once per List, sequentially and outside any
  transaction — each delete runs its own Calendar cleanup, so a batch is never held open across a
  string of external API calls. Partial success is the contract: a List the caller doesn't own (or
  that is already gone) fails on its own and is reported back as such, without aborting the rest of
  the batch. There is no cap on how many Lists one batch may carry. This is the bulk-deletion
  contract for every entity that offers one — Rule 23 applies it to Categories.

---

## Rule 11 — Being blocked at login is not specially handled

If login blocks a User, no cleanup runs in todolist. They are locked out when their session ends, and
their Lists, ListShares, Comments and CalendarSync rows stay as they were. Deleting an account is a
different thing: see Rule 31.

---

## Rule 12 — Only the owner manages a ListTemplate

Only a ListTemplate's owner may create, edit, pause/resume, or delete it — the same sole-authority
pattern as List ownership (Rule 2). A ListTemplate has no collaborator role of its own; the
default-Collaborator set (**TemplateCollaborator**) is just a list of Users to auto-share each
spawned List with (Rule 14), not people with any say over the template itself.

---

## Rule 13 — Each Occurrence spawns an independent List from the template's current checklist

When a ListTemplate's recurrence rule fires, it creates a new List (titled from the template) with
one Task per entry in the template's current `taskTitles`, each `done: false` with no due date.
Nothing carries over from the previous Occurrence's List — unfinished Tasks are left behind on that
(now-historical) List, untouched.

---

## Rule 14 — A template collaborator accepts once, then every Occurrence is shared with them

Adding someone to a ListTemplate creates a `pending` TemplateCollaborator, invited under the same
terms as Rule 4. Only they may accept or decline it. Each Occurrence spawned after they accept gives
them an `accepted` ListShare with nothing further to confirm. A `pending` or `declined`
TemplateCollaborator gets nothing. Collaborators added before ADR-019 count as accepted.

Adding or removing someone only affects future Occurrences, never Lists already spawned.

---

## Rule 15 — Occurrences are anchored to the template's own timezone

A ListTemplate's recurrence rule (what counts as "today," a weekday, or a day of the month) is
evaluated against its own `timezone` field (set at creation and editable afterwards per Rule 19,
and validated as a real IANA zone at both) — never UTC, and never the
owner's current profile setting (the owner's timezone isn't tracked anywhere; see
[domain-model.md](domain-model.md) User). If the owner is later in a different timezone, the
template's schedule does not silently shift.

---

## Rule 16 — Monthly Occurrences clamp to the last day of short months

A ListTemplate with `recurrenceType = monthly` and a `dayOfMonth` beyond a given month's actual
length (e.g. 31 in April, or 29/30/31 in February) spawns on that month's last day instead of
skipping the month entirely or rolling into the next one.

---

## Rule 17 — Deleting a ListTemplate does not delete Lists it already spawned

Deleting a ListTemplate only stops future Occurrences. Every List it already spawned remains fully
intact (Tasks, Comments, ListShares, CalendarSync all untouched) — its `templateId` is simply
cleared. This is a distinct case from Rule 10: there, deleting a List cascades to *its own*
children; here, the *parent* template is removed while its already-spawned Lists survive.

---

## Rule 18 — A paused ListTemplate spawns nothing until resumed

Setting a ListTemplate's `status` to `paused` stops it from spawning new Lists on its schedule, but
preserves all its configuration (checklist, recurrence rule, timezone, TemplateCollaborator set) for
when it's set back to `active`. Distinct from deletion (Rule 17): pausing is fully reversible with
no configuration lost.

---

## Rule 19 — Editing a ListTemplate only affects future Occurrences

Changing a ListTemplate's checklist, recurrence rule, timezone, or TemplateCollaborator set never
retroactively modifies Lists it already spawned — those Lists are independent entities from the
moment they're created (Rule 13). Only the next Occurrence onward reflects the edit.

---

## Rule 20 — Only a Category's owner manages it

Only a Category's owner may create, rename, or delete it — the same sole-authority pattern as List
ownership (Rule 2) and ListTemplate ownership (Rule 12). Categories have no collaborator role.

---

## Rule 21 — Assigning a Category requires access to the List, not ownership of it

Any User with access to a List (owner or accepted Collaborator, same check as the `list` query)
may assign or unassign one of their own Categories on it. Assigning a Category never requires
owning the List — only having a Category of one's own and access to the List being categorized.

---

## Rule 22 — Category assignment is per-User and fully independent

A ListCategoryAssignment is scoped to one User. On a shared List, the owner and each Collaborator
categorize it entirely independently — with no visibility into, or influence over, each other's
choice. A List can be "Work" for its owner and simultaneously uncategorized for a Collaborator.

---

## Rule 23 — Deleting a Category only removes its assignments, never the Lists

Deleting a Category cascades to delete its ListCategoryAssignment rows only. The Lists that were
assigned to it are completely untouched — they simply become uncategorized for that User. Distinct
from Rule 10 (deleting a List cascades to *its own* children); here, deleting the *grouping*
leaves the grouped things alone.

Deleting several Categories at once follows the same bulk contract Rule 10 states for Lists —
sequential, outside any transaction, partial success reported per item, no cap — applying this rule
once per Category, so every List filed under any of them survives as an uncategorized List. Because
the count makes a bulk delete read as if it removed the Lists too, the confirmation shown for one
must say that they survive.

---

## Rule 24 — A ListTemplate's default category only ever applies to the template's own owner

A ListTemplate's optional default Category (see Rule 14 for the analogous TemplateCollaborator
auto-share) is applied as the *owner's own* ListCategoryAssignment on every List the template
spawns — never for TemplateCollaborators, consistent with categorization being per-User (Rule 22).
A Collaborator on a spawned List always starts uncategorized for themselves.

---

## Rule 25 — `everyNDays` fires in Streaks, not single-day pulses

A `recurrenceType = everyNDays` ListTemplate fires for `streakDays` consecutive days (a **Streak**,
see [glossary.md](glossary.md)), then goes quiet for `intervalDays` consecutive days (the rest
period), then repeats — each ON day within a Streak spawns its own independent Occurrence (Rule 13
still applies per-day, not per-Streak). `streakDays = 1` is the degenerate case: a single-day pulse
repeated every `1 + intervalDays` days, which is the entire behavior this recurrence type had before
Streaks existed.

`intervalDays` is required for this recurrence type and must be at least 1, and `streakDays` at
least 1 where it is set. A rest period below 1 makes the cycle equal the Streak, which is `daily`
under another name and was never what the caller meant; the arithmetic also degenerated, with
`intervalDays = -1` giving a cycle length of 0 and a template that silently never fired again.

Streak position is computed as pure calendar arithmetic anchored to `streakStartDate` (defaults to
the template's `createdAt`, in the template's own `timezone` per Rule 15) — `daysSince(streakStartDate)
mod (streakDays + intervalDays) < streakDays` means due. This is deliberately **not** self-healing:
unlike a `lastSpawnedAt`-anchored check, if the spawn cron doesn't run during what should have been an
ON day (e.g. a deploy outage), that day's Occurrence is gone for good — the next run just continues
the calendar-position calculation, it doesn't detect or catch up a missed day. This matches how
`weekly`/`monthly` already work (pure calendar position, no rolling state) rather than the older,
now-superseded `lastSpawnedAt`-rolling approach `everyNDays` used before Streaks — a deliberate
trade-off for determinism and consistency with its sibling recurrence types over resilience against
scheduler downtime.

Existing `everyNDays` templates created before Streaks shipped are **not** migrated: `intervalDays`
changed meaning (it now means rest-days-only, not full cycle length) with no backfill, so a
template's firing cadence may shift once this ships. Accepted as low-impact given how few templates
exist at this stage of the project — not a precedent for skipping migrations on future breaking
field-meaning changes.

---

## Rule 26 — GoogleCalendarConnection tokens are encrypted at rest with AES-256-GCM

`GoogleCalendarConnection.accessToken`/`refreshToken` are never stored in plaintext (ADR-004). Each
value is encrypted individually with AES-256-GCM, a fresh random IV per encryption, keyed by the
`TOKEN_ENCRYPTION_KEY` env var (32 raw bytes, base64-encoded). The key is generated per environment
(dev/prod each get their own) and is never derived from or shared with the hub's own secrets.
`GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` belong to todolist's own Google Cloud project (ADR-019,
which superseded ADR-004's reuse of the hub's client).

Google only re-issues a `refresh_token` when the consent screen is forced (`prompt=consent`, which
the connect flow always sets) — a reconnect that omits one from Google's response keeps the
previously-stored (still encrypted) `refreshToken` rather than overwriting it with nothing.

---

## Rule 27 — Disconnecting Google Calendar revokes the grant but keeps the synced events

Disconnecting revokes todolist's OAuth grant at Google and deletes the stored
`GoogleCalendarConnection` (and with it both tokens). It deliberately does **not** delete the
User's already-synced Calendar events, and does not delete their `CalendarSync` rows:

- The events are data in the User's own calendar, and the published Privacy Policy already tells
  them the events survive — only a List deletion removes an event automatically (Rule 10).
- Keeping the `CalendarSync` rows means a later reconnect + re-sync updates those same events
  instead of creating duplicates. Between disconnect and reconnect the rows are inert, the same way
  Rule 11 leaves everything intact when hub access is revoked.

This is the deliberate asymmetry with Rule 10: there, the User has *lost access to the List*, so
their copy of its event is cleaned up; here they keep the List and only withdraw todolist's write
access to their calendar.

Revocation is best-effort: a revoke call Google refuses is logged and the local tokens are deleted
anyway, and the mutation still reports success — once the row is gone todolist has no Calendar
access either way, and the User's remaining recourse (revoking directly in their Google Account) is
already documented in the Privacy Policy. Disconnecting when nothing is connected is a no-op, not
an error.

---

## Rule 28 — Stale template-spawned Lists are auto-archived, reversibly and without touching Calendar

Because every Occurrence is its own independent List that is kept as history (ADR-013), an active
ListTemplate would otherwise add one card to the overview forever. A daily job archives the ones
that have clearly served their purpose. A List is eligible only when **all** of these hold:

- `templateId` is set — a manually-created List is never auto-archived, however old or finished
- `createdAt` is at least 30 days before now
- it has no undone Tasks (a List with no Tasks at all counts as having none undone)
- it is **not** the newest Occurrence of its template, compared against every List of that template
  whatever its archive state — so an active template always keeps exactly one live card, and a
  template nobody uses any more doesn't quietly vanish from the overview entirely
- `archivedAt` is null (nothing to do) and `unarchivedAt` is null (see below)

Archiving is **view-level only**: it sets `List.archivedAt` and nothing else. Tasks, ListShares,
Comments, `CalendarSync` rows and the User's real Google Calendar events are all untouched, and
nothing cascades. This is the whole reason the job archives rather than deletes: a cron that
hard-deleted Lists would trip Rule 10's cleanup and silently remove events from the calendars of
every User who had synced them — a background job is not an intent to do that.

`myLists` keeps returning archived Lists; hiding them is the client's job. The overview shows them
under its own Archive filter only, and leaves them out of the shell's counts.

**A restore is permanent.** Restoring (owner-only, like every other List lifecycle action — Rule 2)
clears `archivedAt` and sets `unarchivedAt`, which is never cleared again; the job skips any List
that has it, forever, even if that List still satisfies every condition above. A job that overrules
a User's explicit decision on the next timer is the behaviour that makes people stop trusting
automation. There is deliberately no manual archive action to pair with it — archiving is the job's
business, restoring is the User's.

---

## Rule 29 — A Google-side revoke marks the connection stale; it never silently deletes it

A User can withdraw todolist's Calendar access from their Google Account directly, without ever
touching our Settings page (Rule 27's Disconnect). That kills the stored `refreshToken` but leaves
the `GoogleCalendarConnection` row behind, so without this rule Settings goes on claiming
*Connected* forever and every sync fails with a generic error that points nowhere.

todolist notices this **lazily** — only when it next tries to use the grant, because nothing polls
Google in the background. Two calls can notice it:

- a token refresh Google answers with `invalid_grant`
- a token refresh Google answers with `unauthorized_client`, which is what Google returns when the
  refresh token was issued to a different OAuth client. Every connection made before todolist moved
  to its own Google Cloud project (ADR-019) ends this way, and only a reconnect fixes it
- a Calendar API call Google answers with `401`, which matters because the stored access token
  stays usable for up to an hour after the revoke and no refresh is attempted in that window

Either sets `GoogleCalendarConnection.revokedAt`. The row itself is **kept**, deliberately:
deleting it on the first `invalid_grant` would make the app self-heal into a "never connected"
state, and a transient Google failure that happens to carry that code would then silently discard a
connection the User never withdrew. `googleCalendarConnected` therefore stays true, and a second
field, `googleCalendarNeedsReconnect`, carries the staleness — Settings shows a *Reconnect needed*
badge plus a reconnect action instead of the *Connected* badge, and a failed sync says the access
was revoked rather than blaming a missing due date. A successful reconnect clears `revokedAt`.

Two Google responses that look identical are deliberately **not** treated as a revoke:

- `invalid_grant` from the initial code exchange, which means a stale or already-used authorization
  code — "start the flow again", not "the grant is gone"
- any other token-endpoint failure (`invalid_client`, `deleted_client`, a 5xx, a network error),
  which says nothing about whether the User still trusts us. `invalid_client` and `deleted_client`
  mean our own client id or secret is wrong, and flagging on them would mark every User at once for
  a mistake only a configuration fix can repair

Everything Rule 27 says about the User's data still holds: a stale connection is flagged, never
cleaned up behind their back, and the Calendar events already synced stay in their calendar
whichever way the connection ends.

---

## Rule 30 — The same limits apply to everyone

| What | Limit |
| --- | --- |
| List, Task, ListTemplate and Category title | 200 characters |
| Comment | 2000 characters |
| Tasks per List, and checklist entries per ListTemplate | 500 |
| Lists owned per User, archived ones not counted | 200 |
| ListTemplates owned per User | 50 |
| Invitations sent per User | 20 per rolling 24 hours |
| Requests per User | 300 per minute |

Archived Lists (Rule 28) do not count, so a ListTemplate whose Lists get finished never fills the cap
by itself. Unfinished ones are never archived and do count. Restoring an archived List always works.

A limit stops new content. Content that already exceeds one stays readable, editable down and
deletable. A ListTemplate whose owner is at the List limit spawns nothing until there is room, and
does not stop other templates from spawning.

---

## Rule 31 — Deleting an account removes everything the User owns, immediately

A User may delete their account in Settings. It cannot be undone. It removes their Lists (including
those shared with others), ListTemplates, Categories, every Comment they wrote anywhere, their
ListShares, and their GoogleCalendarConnection after revoking it at Google. Before confirming, they
are told how many Lists other people will lose.

The count is of Lists they own that someone has accepted; a List whose invitations are all still
pending is not counted. Invitation stubs (Rule 4) left with no invitation go too.

All rows go in one transaction, so a failure leaves everything. Calendar events are cleaned up as in
Rule 10, best-effort, right after the rows go and outside the request, from a copy taken inside the
transaction: the events of the deleted Lists for every User who synced them, the User's own events
on other people's Lists, then their grant is revoked. A Google failure never blocks the deletion,
and a slow Google never holds the request.

Their login account is shared with other projects and is not deleted; signing in again starts an
empty account. A session that began before the deletion, open in another tab or browser, is refused
and cannot recreate the account: the backend keeps the login identifier and deletion time for up
to three days (pruned daily after two), longer than a session lives. Afterwards the address is
like any unregistered one.

---

## Rule 32 — The demo account is shared and temporary

Anyone can enter the demo account without signing in to login. Its content is writable and returns
to its seed every night at 03:00 UTC. It cannot invite or be invited, connect or sync Google
Calendar, or delete the account. The backend enforces this, not only the UI.

- The demo is off unless `DEMO_ENABLED=true` is set on both apps. Turning it off ends open demo
  sessions on their next request.
- Only the server names the demo identity: Auth.js's `demo` provider reads nothing from the request,
  and the backend fixes the demo's email itself. No other identity may carry the demo's address, so
  no real sign-in can claim or resolve to the demo row.
- Every `.invalid` address is refused as not valid when invited, the demo's among them, so an
  invitation to it leads nowhere and answers like any other `.invalid` address (Rule 4).
- The reset replaces everything the demo owns (Lists, templates, categories, preferences) with the
  same English sample content in one transaction. It never touches another User's rows.
- The demo is one User, so its visitors share Rule 30's 300 requests a minute. One visitor can use
  that budget up for everyone for a minute at a time. That is accepted: anyone can already empty
  the demo, and the nightly reset repairs both.

---

## Rule 33 — New Calendar connections wait for Google's verification

Until Google verifies todolist's use of Calendar, only a User who already has a
GoogleCalendarConnection may connect or reconnect. Everyone else is told it is not available yet.

The backend enforces this in the connect mutation, before anything is sent to Google, and answers
`googleCalendarAvailable` on the User so the frontend never decides it alone. The
`GOOGLE_CALENDAR_VERIFIED` setting opens Calendar to everyone; it is off by default and is switched
on only once Google has approved the scope (docs/google-verification.md).

Disconnecting deletes the GoogleCalendarConnection (Rule 27), so a User who disconnects while the
gate is closed cannot connect again until it opens, and the Disconnect confirmation says so. A User
whose connection needs a reconnect (Rule 29) still has the row and may reconnect.
