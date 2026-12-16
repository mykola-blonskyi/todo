# Architecture

## Overview

Advanced TODO list app at `todo.blonskyi.dev`, a subdomain project of the personal hub
(`blonskyi.dev`, repo `my-projects`). Users sign in through `login.blonskyi.dev`, which admits
anyone (ADR-019); todolist never runs its own login flow. Users create Lists of Tasks, can share a
List or a ListTemplate by typing someone's exact email address, and can optionally push Lists to
their own Google Calendar.

This repo is a single flattened monorepo (`backend/` = NestJS GraphQL API, `frontend/` = Next.js
app) — see [ADR-006](decisions.md) for why the two were merged from separately-scaffolded repos.

---

## Goals

- Reuse login's SSO rather than re-implementing auth; anyone login does not block can sign up
  (ADR-019), with the same limits for everyone (Rule 30) and no directory of other users
- Let a List owner share it with specific collaborators, who can mark tasks done and comment, but
  not edit the list's content
- Optional, explicit, one-way sync of individual tasks to each user's own Google Calendar
- Same four locales as the hub; appearance is the user's own choice — six layouts × twelve
  palettes × light/dark/system, see [ADR-017](decisions.md)
- Fully self-hosted on the existing VPS via Coolify, alongside the hub and its shared Postgres

---

## System Components

### Frontend

Responsibilities:
- All user-facing pages (lists, tasks, sharing, comments, settings, calendar connect)
- Acts as a BFF: the only public entry point, calls the backend GraphQL API server-side
- Auth middleware (`proxy.ts`): decodes todolist's own Auth.js session JWT, redirects to the local
  sign-in page when it's absent, forwards the trusted identity headers when it isn't — plus
  `next-intl` locale routing, same pattern as the hub's own middleware. Only four pages load
  without a session: the home page (`/[locale]`, which shows a public description of the app to a
  signed-out visitor and the Lists overview to a signed-in one), sign-in, `/[locale]/terms` and
  `/[locale]/privacy` (ADR-019; Google's OAuth verification needs the home page and the Privacy
  Policy public)
- Sign-in/sign-out UI of its own (`/[locale]/login`, header sign-out) as an OIDC client of
  `login.blonskyi.dev` — see [ADR-016](decisions.md)
- Google Calendar OAuth callback route (`/api/google/calendar/callback`) — REST, not GraphQL, since
  it's a third-party redirect target

Stack: Next.js 16, TypeScript, shadcn/ui, Tailwind CSS v3 (matched to the hub's version so shadcn
components/theme tokens can be copied directly — see [ADR-007](decisions.md)), `next-themes`
(light/dark/system), cookie-backed mode + palette + layout preferences rendered server-side
(`src/features/preferences`, `src/layouts/*` — [ADR-017](decisions.md)), `next-intl` (en/ru/uk/es,
URL-based, same as hub)

Dependencies: `login.blonskyi.dev`'s OIDC endpoints (discovery, `/authorize`, `/token`, JWKS), the
internal backend API, PostgreSQL (via the backend only — frontend
never talks to Postgres directly)

---

### Backend

Responsibilities:
- GraphQL API (code-first) for all List/Task/Comment/ListShare/CalendarSync operations
- Google Calendar API calls (push events, delete events) using each user's stored
  GoogleCalendarConnection
- Owns the `todo` Postgres database via Prisma

Stack: NestJS, `@nestjs/graphql` (code-first driver), Prisma ORM, PostgreSQL

Dependencies: PostgreSQL (`todo` database, dedicated `todo_app` role — see [ADR-002](decisions.md)),
Google Calendar API

Scheduled jobs (`@nestjs/schedule`, in-process): Occurrence spawn every 6 hours, stale template List
archive daily at 04:00, and the demo reset daily at 03:00 UTC (`DemoService`, Rule 32). The demo
reset also runs at boot when the demo row does not exist yet.

**Not publicly reachable.** No subdomain, no public DNS entry, no CORS config. Only the frontend
container can reach it, over Coolify's private `coolify` Docker network — see
[ADR-003](decisions.md).

---

### Integrations

External systems:

- **login (`login.blonskyi.dev`)** — the shared OpenID Provider for all `*.blonskyi.dev` projects.
  Todolist is a genuine, independent OIDC client of it (ADR-016): authorization code + PKCE via
  Auth.js, RS256 tokens verified against login's JWKS. A valid todolist session already implies a
  `client_members` grant for `todolist`, which login records on first sign-in for anyone it does not
  block (ADR-019) — no separate access-gate call.
- **Hub (`blonskyi.dev`)** — not called. The frontend's `HUB_URL` only builds a link back to it in
  the header. Sharing used to search the hub's member list; ADR-019 replaced that with invitation
  by exact email address.
- **Google OAuth (Calendar scope)** — separate consent flow from sign-in, on todolist's own Google
  Cloud project and OAuth client (ADR-019). New connections stay closed until Google verifies the
  project (business-rules.md Rule 33); the owner's steps are in
  [google-verification.md](google-verification.md).
- **Google Calendar API** — one-way event push/delete per user, triggered manually, never read from.
- **Coolify** — self-hosted PaaS, same VPS as the hub: Docker container orchestration, Traefik
  reverse proxy, SSL, deploy webhooks.
- **GitHub Actions** — CI: lint/format/typecheck/unit/e2e on every push; on merge to `main`, it
  calls one Coolify deploy webhook. It builds no images — Coolify builds them itself from the root
  `docker-compose.yml`, as the Deployment section below says.

---

## Data Flow

### Login / access flow
```
User → todo.blonskyi.dev → frontend middleware (proxy.ts)
→ decode todolist's own Auth.js session JWT via getToken() (host-only `todolist.session-token`,
  no cookie ever shared with the hub or login)
→ absent → the home page, sign-in, Terms or Privacy render signed out; anything else redirects to
  todolist's own sign-in page, callbackUrl = the exact deep-link path
→ sign-in page form POSTs to /api/auth/signin/login, always with a callbackUrl (the deep link, or
  /{locale}; without one Auth.js reuses the last sign-out's redirect, the sign-in page) → Auth.js redirects to login's /authorize
  (PKCE + state) → login/Google → login redirects back to /api/auth/callback/login → Auth.js
  exchanges the code, verifies the ID token against login's JWKS, sets the session cookie
→ present → serve page
→ every server-side backend call resolves the caller from that same session cookie
  (shared/lib/server-identity.ts) and sends x-user-id/x-user-email, plus x-user-signed-in-at (when
  the session's sign-in happened, stamped by the jwt callback), on the outbound GraphQL request
→ backend finds the local shadow User row by identitySub, or claims the stub an invitation left for
  that (lower-cased) email, or creates one — never rebinding a row that already has an
  identitySub (ADR-003, ADR-019); when no row has the identitySub but a DeletedAccount tombstone
  does, a session that signed in before the deletion gets ACCOUNT_DELETED instead (Rule 31)
  — login has already checked the user is not blocked and recorded the todolist client_members
  grant before issuing a token, so no separate access-gate call is needed (ADR-016)

Demo account (Rule 32, only while `DEMO_ENABLED=true` on both apps): the "Try the demo" form on the
sign-in and home pages POSTs to /api/auth/callback/demo, an Auth.js Credentials provider that reads
nothing from the request and returns the fixed demo identity (`todolist-demo`). login is never
contacted. From there it is an ordinary session. The backend's `parseIdentity` pins the demo's email,
refuses it while the demo is off, and refuses any other identity carrying the demo's address;
`@NotForDemo()` operations (invitations, Calendar connect and sync) answer FORBIDDEN to it.

The identity headers exist only on the hop from the frontend server to the backend. They are never
read off an inbound request: the proxy used to stamp them onto the request it forwarded, which made
them forgeable by anyone who could reach a route the proxy did not gate.
```

### Share flow
```
Owner types an exact email address → frontend calls inviteToList / inviteToTemplate
→ backend lower-cases it, refuses the Owner's own address and a previously declined one, counts the
  Owner's invitations in the last 24 hours (Rule 30), finds or creates a stub User for the address,
  creates a pending ListShare / TemplateCollaborator
→ the Owner sees the address and its status, nothing else, whether or not it is registered
→ the invitee's next visit (or first sign-in, which claims the stub) → sees the invitation →
  accepts/declines
→ accepted ListShare → Collaborator on that List; accepted TemplateCollaborator → every later
  Occurrence is shared with them as accepted (Rules 3, 4, 14 in business-rules.md)
```

### Calendar sync flow (one list, one user, manual trigger)
```
User clicks "Sync to Google Calendar" on a List that has a dueDate (and a valid
GoogleCalendarConnection)
→ backend: one all-day event per List, its description a checklist of that List's Tasks (ADR-015)
→ Google Calendar API: insert or update by the stored googleEventId
→ store CalendarSync(userId, listId, googleEventId, googleCalendarId)
→ re-syncing updates the same event rather than creating a second one (Rule 8)
→ (later) List deleted, or a collaborator removed/leaving → backend deletes that user's event,
  best-effort (Rule 10)
```
Marking a Task done does nothing to the Calendar — Rule 9 was retired with ADR-015, along with the
per-Task `CalendarSync.taskId` column.

### Account deletion flow (Rule 31)
```
Settings shows how many shared Lists others will lose (User.ownedSharedListCount) → confirm()
→ deleteAccount (no arguments: the caller's own account)
→ backend, one transaction: lock the users row, copy the Calendar work (syncs of the caller's
  Lists and the caller's own syncs, the connection), write the DeletedAccount tombstone, delete
  every row naming the caller, the users row last, and invitation stubs left with no invitation
→ after commit, in the background: delete each copied event, then revoke the caller's grant;
  failures are logged
→ frontend ends the session like a sign-out and lands on /{locale}?accountDeleted=1
→ another browser still holding a session: its next page load gets ACCOUNT_DELETED from
  fetchNavData → /api/account-deleted re-asks the backend and only then ends that session
```
Not covered: a request already past the users-row lock fails on the missing row instead of
completing, and Calendar cleanup still running when the backend restarts is not resumed.

---

## Deployment

- **VPS**: same server as the hub, Docker + Coolify
- **Build**: Coolify builds both images itself from the root `docker-compose.yml` (Docker Compose
  build pack) — no GHCR, no separately-pushed images
- **Network**: no custom `networks:` block in `docker-compose.yml` — Coolify manages its own
  per-stack network, with "Connect to Predefined Network" enabled on this resource so the backend
  can reach the shared Postgres instance at host `postgres`
- **Domains**: only the `frontend` service gets a public domain (`todo.blonskyi.dev`); `backend`
  gets none, staying internal-only (ADR-003)
- **Database**: same shared Postgres instance as the hub, dedicated `todo_app` role / `todo`
  database — not part of this repo's `docker-compose.yml` (external, already running)
- **Deploy trigger**: `scripts/coolify-deploy.sh`, run by the `deploy` job in
  `.github/workflows/ci.yml` only after every lint/format/typecheck/test job passes on `main`. It
  POSTs the Coolify deploy webhook and then waits on `/api/v1/deployments/{uuid}` for the
  deployment's real outcome. The script's header says why the webhook's own 200 is not that outcome

See `docker-compose.yml`, `backend/Dockerfile`, and `frontend/Dockerfile` at the repo root for the
actual configuration — this section intentionally doesn't duplicate it.

---

## Security

Authentication:
- Todolist is a genuine OIDC client of `login.blonskyi.dev` (ADR-016) — Auth.js (`next-auth`),
  authorization code + PKCE, RS256 tokens verified against login's JWKS. No local
  password/session-verification code of its own beyond Auth.js's own implementation.
- Frontend middleware (`proxy.ts`) decodes todolist's own Auth.js session JWT via `getToken()` on
  every page request — a host-only cookie, never shared with the hub or with login
- Backend trusts requests only from the frontend, over the private Docker network — it does not
  independently re-verify the JWT (see [ADR-003](decisions.md)), unchanged by ADR-016
- Reaching the backend's port is not enough to act as anyone (ADR-019): every GraphQL request must
  carry `x-backend-secret` equal to `BACKEND_SECRET`, which only the frontend's `graphqlFetch`
  sends. A Nest middleware on the `graphql` route compares it in constant time before Apollo parses
  anything and refuses with 401 when it is missing, wrong, or unset on the backend. `/health` stays
  open for the container health check.

Limits (business-rules.md Rule 30, numbers in `backend/src/limits.ts` and
`frontend/src/shared/lib/limits.ts`):
- A refusal is a GraphQL error with `extensions: { code: 'LIMIT_REACHED', limit }`, which the
  frontend shows as a translated message where the thing was being created or edited
- Count caps lock the parent row (`users` for Lists and ListTemplates, `lists` for Tasks) with
  `SELECT ... FOR UPDATE` before counting, so parallel creates at the boundary stop at exactly the
  cap. The Occurrence cron skips a template whose owner is at the List cap and spawns the rest
- Throttling is `@nestjs/throttler`, 300 per minute per User, keyed on the identity the frontend
  forwards, never the IP (every request comes from the frontend container). It counts top-level
  GraphQL fields, not HTTP requests, so aliasing a mutation many times in one request costs as many
  units as sending it many times. All demo visitors are one User, so they share one budget (Rule 32)
- One request is bounded otherwise too: batched (array) bodies are refused, an operation may select
  at most 1000 fields with fragments expanded (nested aliases are the only amplifier, the schema has
  no cycles), the JSON body limit is Nest's default 100kb, and a bulk delete takes at most 500 ids

Authorization:
- List-level: Owner vs Collaborator, enforced in backend resolvers per
  [business-rules.md](../knowledge/business-rules.md) Rules 2–3
- Project-level: login's `client_members` grant for `todolist`, recorded automatically on first
  sign-in for anyone not blocked (open registration, ADR-019) and checked by login itself before it
  ever issues a token — a valid todolist session already
  implies this, so there is no separate access-gate call on the request hot path (ADR-016; this
  supersedes the old Rule 1 hub `project_access` gate, see `knowledge/business-rules.md`)

Secrets Management:
- Environment variables only, never committed; Google Calendar refresh/access tokens encrypted at
  rest in the `GoogleCalendarConnection` table

---

## Backups

- The app runs on a Hetzner VPS. Its database is in the shared Postgres instance, whose daily dump
  keeps the last 14 days on the same host (ADR-019). The Privacy Policy states both, so a change to
  either changes that page too.

---

## Observability

Logging:
- Next.js/Nest default stdout logs, captured by Coolify — same as the hub

Metrics:
- None beyond Cloudflare's edge dashboard, matching the hub's stance at this project's scale

Tracing:
- Not configured — personal project scale doesn't warrant it (same rationale as the hub)
