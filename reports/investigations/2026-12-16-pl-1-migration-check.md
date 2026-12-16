# PL-1 migration check: `20261216120000_sharing_by_email`

2026-12-16. Throwaway `postgres:16-alpine` on port 55437, two databases, removed afterwards.

## Setup

```sh
docker run -d --rm --name pl1-migcheck -p 55437:5432 -e POSTGRES_PASSWORD=x postgres:16-alpine
# A copy of the HEAD schema and every migration except the new one
git show HEAD:backend/prisma/schema.prisma > $S/schema.prisma
cp -R prisma/migrations $S/ && rm -rf $S/migrations/20261216120000_sharing_by_email
docker exec pl1-migcheck psql -U postgres -c "CREATE DATABASE okcase" -c "CREATE DATABASE dupcase"
DATABASE_URL=.../okcase  prisma migrate deploy --schema $S/schema.prisma   # 13 applied
DATABASE_URL=.../dupcase prisma migrate deploy --schema $S/schema.prisma   # 13 applied
```

Old-style rows in `okcase`:

```sql
INSERT INTO users (id, "identitySub", email, name) VALUES
  ('u-owner', 'login-sub-owner', 'Owner@Example.com', 'Owner'),
  ('u-bob',   'hub-user-bob',    '  Bob@Example.COM ', 'Bob'),
  ('u-carol', 'hub-user-carol',  'carol@example.com', NULL);
INSERT INTO lists ... ('l-1', 'Groceries', 'u-owner');
INSERT INTO list_shares ... ('s-1', 'l-1', 'u-bob', 'accepted'), ('s-2', 'l-1', 'u-carol', 'pending');
INSERT INTO list_templates ... ('t-1', 'Chores', 'daily', 'UTC', 'u-owner');
INSERT INTO template_collaborators ... ('tc-1', 't-1', 'u-bob'), ('tc-2', 't-1', 'u-carol');
```

`dupcase` holds two users whose addresses collide once normalized:
`('a', 'sub-a', 'Bob@Example.com')`, `('b', 'hub-b', 'bob@example.com ')`.

## Result: `okcase`

`prisma migrate deploy` (the real `prisma/` folder) applied only `20261216120000_sharing_by_email`.

```
   id    | identitySub |       email       | name
---------+-------------+-------------------+-------
 u-bob   |             | bob@example.com   | Bob
 u-carol |             | carol@example.com |
 u-owner |             | owner@example.com | Owner

  id  | userId  |  status  |   invitedEmail
------+---------+----------+-------------------
 tc-1 | u-bob   | accepted | bob@example.com
 tc-2 | u-carol | accepted | carol@example.com

 id  | userId  |  status  |   invitedEmail
-----+---------+----------+-------------------
 s-1 | u-bob   | accepted | bob@example.com
 s-2 | u-carol | pending  | carol@example.com

template_collaborators.status default: 'pending'::"ListShareStatus"
users_email_normalized: CHECK ((email = lower(btrim(email))))
```

Every identitySub is null, every email is lower-cased and trimmed, and existing template
collaborators are `accepted` while new ones default to `pending`. `invitedEmail` on both tables is
backfilled from the normalized `users.email` (`bob@example.com`, not `  Bob@Example.COM `) and is
`NOT NULL`.

## Result: `dupcase`

```
Applying migration `20261216120000_sharing_by_email`
Error: P3018
Database error code: P0001
ERROR: users.email: two or more rows share an address once trimmed and lower-cased. Merge them by hand, then re-run this migration.
```

The rows are unchanged afterwards (`Bob@Example.com` with `sub-a`, `bob@example.com ` with `hub-b`):
the migration runs in one transaction. Prisma records the migration as failed, so after merging
the rows by hand, run `prisma migrate resolve --rolled-back 20261216120000_sharing_by_email` before
deploying again.

## Re-run after the review fixes

Same day, same setup, after `invitedEmail` joined the migration. The row tables above are from
this run. One difference in setup: the current `schema.prisma` replaced `git show HEAD:...`, since HEAD
now contains this migration. `dupcase` failed exactly as before and added no `invitedEmail` column.

The same instance reproduced the cross-invite deadlock. In two sessions, each locked its own
`users` row, waited a second, then inserted a `list_shares` row pointing at the other session's
user:

```
FOR UPDATE         ->  ERROR: deadlock detected
FOR NO KEY UPDATE  ->  both inserts succeed
```

With `FOR NO KEY UPDATE` held on a row, a second `FOR NO KEY UPDATE` on that row still waited, and
hit `lock_timeout` at 500ms. Per-sender counts stay serialized.

## Drift

`prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma`
prints `-- This is an empty migration.` (re-run: `No difference detected.`) The CHECK constraint is
not expressible in Prisma, so the diff cannot see it either way.
