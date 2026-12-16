# Google Calendar: own Google Cloud project and verification

todolist's Calendar sync moves from the hub's OAuth client to a Google Cloud project of its own
(ADR-019). Google has to verify that project before more than 100 people can connect, so new
connections stay closed until then (business-rules.md Rule 33). This page is the owner's checklist,
the text to paste into Google's forms, and the script for the demo video.

Requirements were checked against Google's pages on 2026-12-16. Google changes its console often:
when a step here no longer matches what you see, Google's page wins.

## What the code expects

| Setting | Where | Value |
| --- | --- | --- |
| `GOOGLE_CLIENT_ID` | Coolify, one entry for both services | the new project's web client id |
| `GOOGLE_CLIENT_SECRET` | Coolify, backend | the new client's secret |
| `GOOGLE_CALENDAR_VERIFIED` | Coolify, backend | unset or `false` until Google approves, then `true` |

- **Redirect URI:** `https://todo.blonskyi.dev/api/google/calendar/callback`
- **Scope:** `https://www.googleapis.com/auth/calendar.events.owned`

When the client changes, every existing connection stops refreshing. Google answers the refresh
with `unauthorized_client`, and todolist marks the connection *Reconnect needed* (Rule 29). Nothing
checks in the background: Settings keeps showing *Connected* until something uses the connection
after its access token expires, at most an hour after the switch. In practice that is the User's
next Sync, which fails with "needs to be reconnected" and links to Settings, where *Reconnect* now
appears. These Users keep their row, so the gate still lets them reconnect.

A wrong secret or an unknown client id answers `invalid_client` instead. That flags nobody, and
every sync fails with a generic error until the configuration is fixed. A valid id and secret of
the wrong client, such as the hub's, cannot be told apart from the intended switch: everyone is
flagged, and reconnecting fixes it once the right values are deployed.

## 1. Create the project

All of this is in the Google Cloud console, under **Google Auth Platform**
([getting started](https://support.google.com/cloud/answer/15544987)).

1. Create a new project, for example `todolist`. Do not reuse the hub's project.
2. **APIs & Services → Library:** enable the **Google Calendar API**.
3. **Google Auth Platform → Overview → Get started.** Choose the **External** audience.
4. **Branding** ([fields](https://support.google.com/cloud/answer/15549049)):
   - App name: `todolist`
   - User support email: an address you read
   - App logo: leave it empty for now. On an external app in production, adding a logo
     needs brand verification first.
   - Application home page: `https://todo.blonskyi.dev/en`
   - Application privacy policy link: `https://todo.blonskyi.dev/en/privacy`
   - Application terms of service link: `https://todo.blonskyi.dev/en/terms`
   - Authorized domains: `blonskyi.dev`
   - Developer contact information: your address
5. **Data Access → Add or remove scopes:** add only `.../auth/calendar.events.owned`. The console
   labels it non-sensitive, sensitive or restricted
   ([minimum scopes](https://support.google.com/cloud/answer/13807380)). No Google page states the
   label in advance. If it shows as non-sensitive, scope verification is not needed: skip to step 5
   of section 4 and open the gate once branding is verified.
6. **Clients → Create client:** type **Web application**, name `todolist web`. Authorized redirect
   URIs: exactly the one in the table above. JavaScript origins: none. Copy the client id and
   secret into a password manager. Never put them in the repository or in this file.
7. **Audience:** publish the app (**Publish app**, status *In production*). Do not stay in
   *Testing*. Testing is limited to 100 listed test users, and their refresh tokens expire
   after 7 days, so sync would break every week
   ([audience](https://support.google.com/cloud/answer/15549945)).

An unverified app in production shows Google's "unverified app" screen. It is also capped at 100
new users over the project's whole life, and Google cannot reset the cap
([user cap](https://support.google.com/cloud/answer/7454865)). The gate exists so the cap is not
spent before verification: only people who were already connected can connect meanwhile. Each of
them who reconnects is new to this project and does count, so before the switch check that the
number of connections is well under 100:
`SELECT count(*) FROM google_calendar_connections;`

## 2. Verify the domain

Google verifies every authorized domain through Google Search Console, and the account doing it must
be an owner or editor of the project
([requirements](https://support.google.com/cloud/answer/13464321)).

1. In [Search Console](https://search.google.com/search-console), add a **Domain** property for
   `blonskyi.dev`.
2. Add the DNS TXT record it gives you at your DNS provider, then press **Verify**.
3. Use the same Google account as the Cloud project's owner.

## 3. Switch production to the new client

The code with the gate can ship before the new project exists. It keeps working with the old
values, and new connections are refused from the start.

1. Merge and deploy the epic with `GOOGLE_CALENDAR_VERIFIED` unset. Calendar works as before, and
   only already-connected people can connect.
2. In Coolify, change `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` to the new client's values,
   then redeploy. The frontend needs the new id too, because it builds Google's consent URL.
3. An hour after the redeploy, press **Sync to Google Calendar** on a List with a due date. It
   fails with "needs to be reconnected", and Settings now shows *Reconnect needed*. If you want to
   record the demo video (section 6) in the same sitting, stop here and record it now: its step 3
   is this Reconnect.
4. Otherwise press **Reconnect**. You should see todolist's own consent screen, with the
   unverified-app warning, asking for the narrower scope.
5. Sync the List again and check the event in Google Calendar. This is the first real Calendar
   call with `calendar.events.owned`; until now everything ran against a mock.
6. Optional cleanup, after a day: remove `https://todo.blonskyi.dev/api/google/calendar/callback`
   from the hub's client. Do not delete the hub's client itself, because login uses it.

## 4. Submit for verification

Google's steps: [submitting your app](https://support.google.com/cloud/answer/13461325) and
[sensitive scope verification](https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification).

1. Branding must be verified first. In **Verification Center** this is the lighter brand check,
   which Google estimates at 2 to 3 business days.
2. The home page must be public, describe the app, and link the privacy policy at the same URL as
   the consent screen. Both already do.
3. Record the video (section 6), upload it to YouTube as **Unlisted**.
4. **Verification Center → Prepare for verification:** paste the justification (section 5) and
   the video link, then submit. Google estimates about 10 business days for sensitive scopes
   ([FAQ](https://support.google.com/cloud/answer/13463817)) and writes to the project's owners and
   editors.
5. When Google approves, set `GOOGLE_CALENDAR_VERIFIED=true` in Coolify and redeploy. Settings then
   offers Connect to everyone. Never set it earlier: each new person counts against the 100-user
   cap until approval.

The privacy policy already carries the Limited Use statement required by the
[Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy).
If the reviewer asks for it on the home page instead, the FAQ accepts either place.

## 5. Scope justification (paste into the form)

> todolist is a to-do list app. A user can optionally connect Google Calendar and press "Sync" on
> a list that has a due date. todolist then creates one all-day event on that date in the user's
> primary calendar, with the list's title and its tasks as a checklist in the description. Pressing
> Sync again updates that same event. Deleting the list, or leaving a list someone shared, deletes
> the event. todolist only ever inserts, updates and deletes the events it created itself, and it
> stores their ids for that. It never reads, lists or searches the user's other events, calendars
> or settings, and it never runs in the background: every call follows a click by the user.
>
> We request calendar.events.owned, the narrowest scope that allows events.insert, events.update
> and events.delete on the user's primary calendar. calendar.app.created is narrower, but it only
> covers secondary calendars that the app creates. Users want the event in the calendar they
> already look at, not in a separate calendar they would have to find and turn on.
> calendar.events would also reach calendars that other people share with the user, which we do
> not need. Read-only scopes cannot create events.

## 6. Demo video script

Google requires English, the full consent screen with the app name, the OAuth client id visible in
the address bar, and the feature that uses each scope
([requirements](https://support.google.com/cloud/answer/13464321)). Record the browser window at a
size where the address bar is readable. Set the interface to English, and the consent screen's
language picker to English too.

The recording needs the consent screen, so start from an account whose Settings shows
*Reconnect needed*: a healthy connection offers only Disconnect, and Disconnect deletes the
connection, after which the gate refuses that account. Two ways to get there:

- Your own account at step 3.3 of section 3, before you reconnect.
- If you already reconnected: remove todolist at `https://myaccount.google.com/connections`,
  then press Sync on a List. Google answers 401, and Settings shows *Reconnect needed*.

Only if no account has a connection at all, set `GOOGLE_CALENDAR_VERIFIED=true` for the few
minutes of the recording, then set it back. Anyone who connects in that window counts toward the
100-user cap.

1. Open `https://todo.blonskyi.dev/en` signed out. Scroll the home page past the Google Calendar
   paragraph, and click the Privacy Policy link. Scroll to its Google Calendar section.
2. Sign in. Open a List, give it a due date, and add two or three tasks.
3. Open **Settings**. Show the Google Calendar section, then press **Reconnect** (or **Connect**).
4. On Google's account chooser and consent screen, **pause** and zoom on the address bar. Show
   `client_id=` with the client id, then the app name `todolist`, the requested permission, the
   home page and the privacy policy links. Accept.
5. Back in Settings, show *Connected*.
6. Open the List and press **Sync to Google Calendar**. Show the confirmation.
7. In a second tab, open Google Calendar on the due date and open the event. Show the title and
   the task checklist.
8. Back in todolist, rename a task, press Sync again, and refresh Google Calendar to show the same
   event updated, not a second one. This covers `events.update`.
9. Delete the List in todolist and refresh Google Calendar to show the event gone. This covers
   `events.delete`.
10. Last, because the gate then refuses your account until approval: in Settings, press
    **Disconnect**. Then show the app gone from
    `https://myaccount.google.com/connections`.

Say or caption each step in English. Two or three minutes is enough.
