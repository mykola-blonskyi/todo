# PL-7: sign-up to sharing against a real login

2026-12-16. Evidence for [docs/launch.md](../../docs/launch.md). Every e2e test mints a session
directly, so this is the first run that signs in through login with open registration.

## Setup

- login: `git archive origin/main` of the login repo (commit `0e4797b`), built and run as
  `login serve` on port 4710, with generated test secrets.
- One throwaway `postgres:16-alpine` with two databases, `login` and `todo`. Removed afterwards.
- todolist at this branch: `nest build` + `node dist/main` (port 4720), `next build` +
  `next start` (port 3710), `DEMO_ENABLED=true` on both.
- `todo` was migrated with `main`'s migrations only, given old-style rows, then upgraded with
  the epic's migrations, as the deploy will do:
  - Olga, `identitySub` = her login sub, email `Olga@PL7.test`, owns a List shared with Bob
  - Bob, `identitySub` = a hub id (invited before he signed in), email ` bob@pl7.test`
- login rows: Olga and Bob approved with a `todolist` grant; Sam and Tina `pending`, no grant
  (what Google sign-in leaves for a stranger); Mallory `blocked`.
- Google cannot run here. Each person's sign-in uses login's documented way to test without
  Google ("Testing without Google" in its `examples/go-client/README.md`): a seeded `sessions`
  row and a signed `login_session` cookie. Everything after that ran for real: the home page's
  form, `/authorize`, login's `CompleteOrDeny`, code exchange, the ID token, the claim by email.
  No password sign-in was used.
- Playwright (Chromium), one browser context per person.

## Result

```
Phase: client closed (as in production today)
  ✓ existing member Olga signs in through login and sees her own pre-migration List
    stranger lands on http://localhost:4710/login?authRequestID=…
    page text: Awaiting approval sam@pl7.test is signed in, but your account hasn't been approved yet. …
  ✓ stranger Sam is stopped at login while the client is closed
(register-client again with REGISTER_OPEN_REGISTRATION=true)
Phase: client re-registered open
  ✓ stranger Sam: home page -> login -> back to todolist, signed in
  ✓ Sam invites tina@pl7.test, who has no todolist account
  ✓ second stranger Tina signs up, finds the invitation, accepts, opens the List
  ✓ Sam sees Tina as an accepted collaborator on the same List
  ✓ Sam deletes the account; Settings warned about 1 shared List
  ✓ Sam signs in again (login session still live) to an empty account
  ✓ Tina no longer sees Sam's deleted List
    blocked user lands on http://localhost:4710/login?authRequestID=…
  ✓ blocked Mallory is refused at login
  ✓ old user Bob (identitySub was a hub id) gets his own List and Olga's shared one
  ✓ Olga still signs in after the re-registration
Phase: demo account
  ✓ enters the demo from the home page
  ✓ edits a demo List; the share form is replaced by "Sharing is turned off in the demo."
  ✓ Settings refuses Calendar and deletion in the UI
    backend inviteToList as demo -> FORBIDDEN
    backend deleteAccount as demo -> FORBIDDEN
    backend syncListToCalendar as demo -> FORBIDDEN
  ✓ signs out, enters the demo again from the sign-in page
  ✓ same browser signs in as Olga: her Lists, no demo banner, no demo Lists, deletion offered
(register-client again without the flag)
closed again, Tina (pending, holds grant): http://localhost:4710/login?… | Awaiting approval …
```

Afterwards at login, Sam and Tina are still `pending` site-wide and each holds a `todolist` grant.

## What re-running `register-client` changes

`db.UpsertClient` overwrites `name`, `secret_hash`, `redirect_uris`, `post_logout_redirect_uris`,
`scopes`, `kind` and `open_registration`, each from its variable or that variable's default. Same
secret, re-hashed with a new salt, still verifies. Snapshot before and after the open re-run:
only `open_registration` and the hash changed. `client_members` (2 rows), `sessions` (2),
`refresh_tokens` (2, one seeded) and `auth_requests` (1) were identical.

## Bug found and fixed

After any sign-out, signing in again, as a real person or into the demo, landed on the sign-in page
while signed in. Without a `callbackUrl` in the form, Auth.js reused its `authjs.callback-url`
cookie, which the sign-out had set to `/{locale}/login`. Account deletion had the same effect,
landing on `/{locale}?accountDeleted=1`. The sign-in and demo forms now always send one, `/{locale}`
by default. `frontend/tests/login-sign-in-button.test.tsx` fails without the change. The walkthrough
above ran on the fixed build.

## Rollback

`main`'s Prisma client, generated from `main`'s schema, against the migrated database:

```
OK   old code reads a signed-in user
FAIL old code reads an unclaimed stub - Error converting field "identitySub" of expected non-nullable type "String", found incompatible value of "null".
FAIL old code shares a List - Null constraint violation on the fields: (`invitedEmail`)
FAIL old code writes a mixed-case email - … violates check constraint "users_email_normalized"
```

After the rollback SQL in docs/launch.md, on a copy: all four succeed, a stub is rebound by email,
and `main`'s `prisma migrate deploy` says `No pending migrations to apply.` The roll-forward SQL
then ran cleanly on the same copy.

## Not covered

- Google sign-in itself, and the pages login shows during it
- Production: Coolify, the real login database, the shared dump
- Calendar against Google (see docs/google-verification.md)
