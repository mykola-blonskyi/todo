# Public launch checklist

The steps that take `epic/public-launch` to production and open sign-up (ADR-019). Follow them in
order. Each step says how to undo it. Run SQL against the `todo` database unless it says `login`.

"Checked locally" means the command or query ran on 2026-12-16 against a throwaway copy: login's
`main`, todolist's production builds, and a `todo` database upgraded from `main`'s schema
([walkthrough](../reports/investigations/2026-12-16-pl-7-launch-walkthrough.md)). "Not run" means
it needs production and nobody has run it yet.

## 1. Before the merge

1. **Duplicate addresses.** The first migration stops if two users share an address once trimmed
   and lower-cased. Expect no rows. Otherwise merge those users by hand first. Run in
   production on 2026-12-16: no rows.

   ```sql
   SELECT lower(btrim(email)) AS address, count(*), array_agg(id) AS user_ids
   FROM users GROUP BY 1 HAVING count(*) > 1;
   ```

2. **Calendar connections.** Each one that reconnects later counts toward Google's lifetime cap
   of 100 users ([google-verification.md](google-verification.md)). Expect well under 100. Run in
   production on 2026-12-16: none. So nobody passes the gate, and the demo video needs the
   "no account has a connection" path in section 6 there.

   ```sql
   SELECT count(*) FROM google_calendar_connections;
   ```

3. **Nightly dump.** In Coolify, open the shared Postgres resource, then **Backups**. Confirm that
   `todo` is among the databases dumped and that the last run succeeded. The Privacy Policy
   promises daily dumps kept for 14 days. Checked on 2026-12-16: 14 dumps, the newest from 03:30 UTC
   that day, and it contains `todo`.
4. **Backup.** Take a dump of `todo` and keep it off the server until the launch has settled.
   Not run.

   ```sh
   docker exec <postgres container> pg_dump -U postgres -Fc todo > todo-before-launch.dump
   ```

5. **Deploy token.** On 2026-09-14 the deploy job could start a deployment but not read its result:
   the Coolify token lacks the `read` ability, so the job goes red even when the deployment works
   ([investigation](../reports/investigations/2026-09-14-deploy-reports-success-while-production-stays-stale.md)).
   Give the `todo auto-deploy` token `read`, or check the deployment in Coolify by hand. Not run.

## 2. Environment, in Coolify

Set these on the todolist resource before the merge. Old code ignores the new ones.

| Variable | Service | Value | Without it |
| --- | --- | --- | --- |
| `BACKEND_SECRET` | backend and frontend, one entry | `openssl rand -base64 32` | The deploy fails (`:?` in `docker-compose.yml`). If the two services see different values, every page fails with 401 from the backend |
| `GOOGLE_CALENDAR_VERIFIED` | backend | leave unset (`false`) | Unset is right until Google approves the scope. `true` too early spends the 100-user cap |
| `DEMO_ENABLED` | backend and frontend, one entry | `true` to open the demo, see step 5 | Missing means the demo is off: no "Try the demo" button, and its route signs nobody in |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | id for both, secret for backend | unchanged at merge | They now mean todolist's own Google project. Switch them later, per [google-verification.md](google-verification.md) section 3 |

Unchanged: `DATABASE_URL`, `TOKEN_ENCRYPTION_KEY`, `APP_URL`, `AUTH_URL`, `HUB_URL` (the frontend
still links to the hub), `OIDC_ISSUER`, `OIDC_CLIENT_SECRET`, `AUTH_SECRET`.

`PROJECT_SLUG` is no longer read, and `HUB_URL` no longer reaches the backend. Keep both until
the end of step 6: the old backend refuses to start without them, so a rollback needs them.

## 3. Merge and verify the deploy

1. Merge `epic/public-launch` into `main`. CI deploys it, and the backend runs both migrations
   before it starts.
2. Check the migrations. Expect `20261216150000_deleted_accounts` and
   `20261216120000_sharing_by_email`, both finished and neither rolled back. Checked locally.

   ```sql
   SELECT migration_name, finished_at, rolled_back_at
   FROM _prisma_migrations ORDER BY started_at DESC LIMIT 3;
   ```

3. Signed out, open `https://todo.blonskyi.dev/en`, `/en/terms` and `/en/privacy`. Each shows a
   public page.
4. Sign in. Your own Lists, shares and templates are all there: the migration cleared every
   `identitySub`, and your first sign-in claims your row again by email. Checked locally with two
   pre-existing users, one of them invited before he ever signed in.
5. Open a List shared with you and one you share. Both work.

Nobody new can sign up yet: login still runs `todolist` closed.

## 4. Open registration at login

`register-client` overwrites every field of the `todolist` row in login's `clients` table. Members,
IdP sessions and refresh tokens are untouched (checked locally: same rows before and after). So
first read the row, and pass every field back unchanged. Run against the `login` database:

```sql
SELECT client_id, name, redirect_uris, post_logout_redirect_uris, scopes, kind, open_registration
FROM clients WHERE client_id = 'todolist';
```

Then run the running login image's own `register-client`, inside the login container's network.
Put the values in a file readable only by you, so the secret stays out of shell history. Not run
in production. The same command ran locally against a copy of login's `main`.

```sh
umask 077; cat > /tmp/todolist-client.env <<'EOF'
DATABASE_URL=<login's DATABASE_URL, from its Coolify resource>
REGISTER_CLIENT_ID=todolist
REGISTER_CLIENT_NAME=<name, as in the row>
REGISTER_CLIENT_SECRET=<todolist's OIDC_CLIENT_SECRET, from Coolify>
REGISTER_REDIRECT_URIS=https://todo.blonskyi.dev/api/auth/callback/login
REGISTER_POST_LOGOUT_REDIRECT_URIS=<post_logout_redirect_uris, comma-separated, or empty>
REGISTER_SCOPES=<scopes, comma-separated>
REGISTER_KIND=<kind>
REGISTER_OPEN_REGISTRATION=true
EOF
docker run --rm --network container:<login container> --env-file /tmp/todolist-client.env \
  "$(docker inspect --format '{{.Config.Image}}' <login container>)" register-client
rm /tmp/todolist-client.env
```

The secret must be the one todolist already uses. login stores only its hash, so any other value
breaks every sign-in until `OIDC_CLIENT_SECRET` matches it. The log line ends with
`"open_registration":true`. Run the SELECT again: only `open_registration` should differ.

## 5. Demo account

Set `DEMO_ENABLED=true` on the todolist resource, one entry for both services, and redeploy. The
backend creates the demo row at boot. Then, signed out:

1. On the home page, press **Try the demo**. A banner says the account is shared.
2. Open a List and add a Task. There is no invite form, and Settings says Calendar and deletion
   are off in the demo.
3. Sign out, then sign in as yourself in the same browser. You land on your own Lists, with no
   banner and no demo Lists.

Checked locally, including the backend answering `FORBIDDEN` to the demo for invitations, Calendar
sync and account deletion.

## 6. Check with an account that was never a member

Use a Google account that has never signed in to todolist.

1. Signed out, on `https://todo.blonskyi.dev/en`, press **Continue to login.blonskyi.dev** and sign
   in with Google. You land back on todolist's home with no Lists.
2. Invite that account's address to a List from your own account, then accept the invitation as the
   new account.
3. On the `login` database, the account is still `pending` site-wide and now holds a `todolist`
   grant:

   ```sql
   SELECT u.email, u.status, m.granted_at
   FROM users u JOIN client_members m ON m.user_sub = u.sub AND m.client_id = 'todolist'
   WHERE u.email = '<that address>';
   ```

4. Delete the test account in Settings.

After a week with no rollback, remove `PROJECT_SLUG` from Coolify. Remove `HUB_URL` only if no other
service reads it: the frontend still does.

## Calendar

Calendar has its own steps, on its own schedule: [google-verification.md](google-verification.md).
Nothing above depends on them.

## Rolling back

**Step 2, environment.** Remove the new variables. The old code never reads them.

**Step 3, the merge.** Reverting the merge alone is not enough. Old code fails on the new schema
(checked locally with `main`'s Prisma client):

- anyone whose row was not claimed since the deploy cannot sign in: their `identitySub` is null,
  and the old client refuses to read the row
- every new share fails: `invitedEmail` is required and the old code does not set it
- a sign-in whose address is not lower-case fails the new CHECK constraint

So revert the merge on `main`, let CI deploy it, then run this once the old code is live. Checked
locally: afterwards the old client reads every row, rebinds an unclaimed row by email at sign-in,
shares again, and its `migrate deploy` reports no pending migrations.

```sql
BEGIN;
UPDATE "users" SET "identitySub" = 'unclaimed:' || "id" WHERE "identitySub" IS NULL;
ALTER TABLE "users" DROP CONSTRAINT "users_email_normalized";
ALTER TABLE "list_shares" ALTER COLUMN "invitedEmail" DROP NOT NULL;
ALTER TABLE "template_collaborators" ALTER COLUMN "invitedEmail" DROP NOT NULL;
COMMIT;
```

Between the revert deploy and this SQL, people who have not signed in since the launch get an
error. While rolled back, the old code ignores what the new code added. Read from `main`'s code, not run: a pending template
collaborator gets later Occurrences without accepting, and a deleted account's other open session
(at most 24 hours) brings the account back empty. The other choice is to restore the step 1 dump,
which loses everything written since.

To go forward again after a rollback, the migrations count as applied and will not run again, so
run their effect by hand before the deploy, after the step 1.1 query returns no rows:

```sql
BEGIN;
UPDATE "users" SET "identitySub" = NULL WHERE "identitySub" <> 'todolist-demo';
UPDATE "users" SET "email" = lower(btrim("email"));
ALTER TABLE "users" ADD CONSTRAINT "users_email_normalized" CHECK ("email" = lower(btrim("email")));
UPDATE "list_shares" s SET "invitedEmail" = u."email" FROM "users" u
  WHERE u."id" = s."userId" AND s."invitedEmail" IS NULL;
UPDATE "template_collaborators" c SET "invitedEmail" = u."email" FROM "users" u
  WHERE u."id" = c."userId" AND c."invitedEmail" IS NULL;
ALTER TABLE "list_shares" ALTER COLUMN "invitedEmail" SET NOT NULL;
ALTER TABLE "template_collaborators" ALTER COLUMN "invitedEmail" SET NOT NULL;
COMMIT;
```

**Step 4, open registration.** Run the same command with `REGISTER_OPEN_REGISTRATION` removed.
Checked locally: a `pending` user is then stopped at login's "Awaiting approval" page, even one who
already holds a `todolist` grant. A session they already have in todolist lasts until it expires,
at most 24 hours. Their rows stay.

**Step 5, demo.** Unset `DEMO_ENABLED` and redeploy. Open demo sessions end on their next request.
The demo's own rows stay, and no one can sign in to them.
