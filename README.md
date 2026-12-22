# LendLoop

Borrow what you need. Lend what you don't.

A neighborhood tool-lending board. Neighbors list tools, ask to borrow them for a few days, and get notified by email. Loans that are not returned on time trigger a daily reminder.

**Stack:** Next.js 16 (App Router), Clerk, Convex, n8n, TypeScript.

## Run it locally

You need Node 22+, Docker, and a free Clerk application.

```bash
npm install
npx convex dev --once          # creates a local backend, no Convex account needed; stops on a missing variable
```

**1. Clerk.** In the Clerk dashboard, activate the [Convex integration](https://dashboard.clerk.com/apps/setup/convex). Then open Sessions > Customize session token and make sure the claims contain:

```json
{ "email": "{{user.primary_email_address}}", "given_name": "{{user.first_name}}" }
```

Copy `.env.example` to `.env.local` and fill in both Clerk keys. Keep the lines Convex already wrote there.

**2. Secrets and automation.**

```bash
npm run n8n:prepare            # generates secrets, credentials and workflows (all git-ignored)
npx convex env set CLERK_JWT_ISSUER_DOMAIN https://your-app.clerk.accounts.dev
npx convex env set --from-file n8n/.generated/convex.env
docker compose --env-file .env.automation up -d
```

**3. Start.** Run each in its own terminal:

```bash
npx convex dev
npm run dev
```

| What | Where |
|---|---|
| App | http://localhost:3000 |
| Emails sent by n8n (Mailpit) | http://localhost:8025 |
| n8n editor | http://localhost:5678 |

**4. Make yourself an admin**, after signing in once:

```bash
npx convex run users:setRole '{"email":"you@example.com","role":"admin"}'
```

Checks: `npm test`, `npm run typecheck`, `npm run build`.

### Environment variables

| Variable | Set in | Purpose |
|---|---|---|
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | `.env.local` | Clerk |
| `NEXT_PUBLIC_CONVEX_URL`, `CONVEX_DEPLOYMENT` | `.env.local` | Written by `npx convex dev` |
| `CLERK_JWT_ISSUER_DOMAIN` | Convex | Whose tokens Convex accepts |
| `N8N_WEBHOOK_URL` | Convex | Where events are sent |
| `CONVEX_TO_N8N_SECRET` | Convex, n8n credential | Signs Convex to n8n |
| `N8N_TO_CONVEX_SECRET` | Convex, n8n credential | Signs n8n to Convex |
| `N8N_ENCRYPTION_KEY` | n8n | Encrypts n8n credentials at rest |

## Architecture

```
Browser ── Clerk session ──> Convex functions ──> Convex database
                                   │  loan change + notification row, one transaction
                                   ▼
                        signed webhook ──> n8n: Request notification ──> email
                                   ▲              claim / confirm (signed)
                                   │
        n8n: Overdue reminders (09:00 UTC) ── claim overdue loans ──> email ── write back result
        n8n: Error handler ── email to the operator + failure row on the admin page
```

| Path | Content |
|---|---|
| `lib/domain.ts` | Date, overlap and availability rules, shared by the server and the UI |
| `convex/tools.ts`, `loans.ts`, `users.ts` | Everything the browser can call |
| `convex/notifications.ts`, `reminders.ts` | Outbox, retries, claims |
| `convex/http.ts` | The five signed endpoints n8n calls |
| `n8n/workflows/` | Exported workflows |

### How a notification survives a failure

1. The loan change and its notification row are written in one Convex transaction. One cannot exist without the other.
2. Convex sends a signed webhook. If n8n does not answer 2xx, it retries up to 5 times with a growing delay.
3. n8n claims the event before sending. A duplicate delivery gets `claimed: false` and stops.
4. n8n confirms the send. If no confirmation arrives within 15 minutes, a Convex cron delivers the event again.
5. After 5 attempts the row is marked `failed`, and an admin sees it with a "Send again" button.

Reminders use the pair (loan, day) as their idempotency key. A run claims its reminders under its own id, so a retried request gets the same list and a second run gets nothing that is already taken.

**The limit:** delivery is at-least-once. If n8n sends an email and dies before confirming, that email can go out twice. SMTP has no idempotency key, and I prefer a rare duplicate to a lost message.

## Security decisions

- **Access rules live in Convex.** Every function reads the user from the verified token. None accepts a user id as "who I am". The checks in Next.js only spare a visitor an empty page.
- **Nobody can promote themselves.** `setRole` is an internal function, reachable from the Convex CLI or dashboard only.
- **An admin moderates and does not impersonate.** Admins remove listings, view loans and set Trusted Lender. They cannot edit a listing or answer a request for someone else.
- **Ids cannot be probed.** A request that is not yours gives the same answer as one that does not exist.
- **One secret per direction.** A leak on one side does not let anyone forge messages for the other.
- **Signatures cover the raw body, and the timestamp is inside it.** Messages older than 5 minutes are refused. Both sides compare in constant time.
- **Secrets stay out of git.** The exported workflows only reference credential ids. Workflow code cannot read n8n's environment.
- **The lender confirms a return**, because the lender is the one holding the tool.

## Data minimization

- The public page returns name and category. No id, no owner, no dates.
- Signed-in neighbors see a lender's first name and the booked dates of a tool, never who booked it.
- No query returns an email address, not even to an admin. The tests check it.
- A webhook carries the recipient, the tool name and the dates. It never names the other neighbor.
- n8n does not keep successful executions. Failed ones are deleted after 72 hours. Email addresses are stripped from error reports.

## What I would change for production

- **Hosting:** Convex cloud, n8n behind TLS with Postgres and queue mode, its editor off the public internet.
- **Email:** a transactional provider with an idempotency key, bounce handling and an unsubscribe choice for reminders.
- **Secrets:** a secrets manager, and two valid keys at a time so a signature key can be rotated without downtime.
- **Abuse:** rate limits per user (`@convex-dev/rate-limiter`). Today there are only caps on listings and pending requests.
- **Accounts:** a Clerk webhook to erase a user's data when the account is deleted, and a retention period for old loans.
- **Audit:** an append-only log of admin actions.
- **Monitoring:** Sentry for the app, and an outside check that the daily job ran. Today the admin page shows when it is late, but someone has to look.
- **Scale:** pagination. Lists stop at 100 or 200 rows.
- **Time zones:** dates are UTC days. A real neighborhood needs its own time zone.
- **Content security policy:** set once the final Clerk domain is known.
