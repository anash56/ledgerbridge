# LedgerBridge

LedgerBridge is a multi-tenant B2B order, invoicing, payment reconciliation, and WhatsApp notification platform built as a modular monolith with Node.js / Express 5, Prisma / PostgreSQL, and React / Vite.

> The backend runs on a free tier, so the first request after a period of inactivity can take up to a minute while the server and database wake up.

## 1. Requirements Checklist

| Requirement | Implementation |
| --- | --- |
| Multi-tenant organization onboarding & lifecycle | `server/src/services/organization.service.js`, `server/src/routes/organization.routes.js`, `client/src/pages/workspace/OrganizationsPage.jsx` |
| Cookie-based JWT auth + rotating refresh sessions | `server/src/services/auth.service.js`, `server/src/services/token.service.js`, `server/src/utils/cookies.js`, `server/src/config/auth.js` |
| Team member management & granular permissions | `server/src/services/team.service.js`, `server/src/routes/team.routes.js`, `client/src/pages/workspace/TeamPage.jsx` |
| Order creation, editing, approval/rejection | `server/src/services/order.service.js`, `server/src/routes/order.routes.js`, `client/src/pages/workspace/OrdersPage.jsx` |
| Invoice generation (1:1 from approved orders) & approval | `server/src/services/invoice.service.js`, `server/src/routes/invoice.routes.js`, `client/src/pages/workspace/InvoicesPage.jsx` |
| Partial payments & concurrent overpayment locking (`FOR UPDATE`) | `server/src/services/payment.service.js`, `server/src/routes/payment.routes.js`, `client/src/pages/workspace/PaymentsPage.jsx` |
| Reconciliation (`Ordered -> Invoiced -> Paid -> Balance Due`) + CSV export | `server/src/services/payment.service.js`, `client/src/pages/workspace/ReconciliationPage.jsx` |
| Platform-wide orders & cross-org reconciliation + CSV | `server/src/services/platform.service.js`, `server/src/routes/platform.routes.js`, `client/src/pages/workspace/PlatformOrdersPage.jsx`, `client/src/pages/workspace/PlatformReconciliationPage.jsx` |
| Permission-scoped reporting, analytics, user filter & CSV export | `server/src/services/reporting.service.js`, `server/src/controllers/reporting.controller.js`, `client/src/pages/workspace/ReportsPage.jsx` |
| Durable Notification outbox (`QUEUED`) + background worker (`FOR UPDATE SKIP LOCKED`) | `server/src/services/notification.service.js`, `server/src/app.js`, `server/src/server.js` |
| WhatsApp delivery (Simulator & Meta Cloud API + HMAC webhook) | `server/src/providers/whatsapp/`, `server/src/controllers/whatsapp-webhook.controller.js`, `client/src/pages/workspace/NotificationsPage.jsx` |
| Standardized `{ before, after }` audit logging & UI viewer | `server/src/services/audit.service.js`, `client/src/pages/workspace/AuditPage.jsx` |

## 2. Tech Stack & Architecture

- **Backend**: Node.js (CommonJS), Express 5, Zod validation, `bcryptjs`, `jsonwebtoken`, `cookie-parser`, Prisma ORM 6.
- **Database**: PostgreSQL 17 (`docker-compose.yml` exposes port `5433` locally).
- **Frontend**: React 19, Vite, React Router 7, Axios (with automatic 401 refresh interceptor), Recharts, Lucide icons.
- **Testing**: Built-in Node test runner (`node --test`).

```mermaid
flowchart LR
  Browser["React + Vite Client<br/>(Vercel / localhost:5173)"] -->|"HTTPS + HttpOnly Cookies<br/>/api/*"| API["Express 5 Modular Monolith<br/>(Render / localhost:5000)"]
  API -->|"Prisma ORM<br/>Tenant-scoped queries + FOR UPDATE"| DB[("PostgreSQL 17")]
  API -->|"INSERT QUEUED row"| Outbox[("notifications table<br/>Durable Outbox")]
  Worker["In-process Outbox Worker<br/>(3s poll + immediate tick,<br/>FOR UPDATE SKIP LOCKED)"] -->|"Claim & dispatch"| Outbox
  Worker -->|"SIMULATOR or META"| WhatsApp["WhatsApp Provider<br/>(Simulator / Meta Cloud API)"]
  WhatsApp -->|"HMAC-SHA256 Webhook<br/>/api/webhooks/whatsapp"| API
```

## 3. Local Setup

### Prerequisites
- Node.js 20+ and npm
- PostgreSQL 17 (or Docker Desktop to run `docker-compose.yml`)

### Step-by-step Setup

1. **Start PostgreSQL** (via Docker Compose):
   ```bash
   docker compose up -d
   ```

2. **Install dependencies**:
   ```bash
   cd server && npm install
   cd ../client && npm install
   ```

3. **Configure environment variables**:
   ```bash
   cp server/.env.example server/.env
   cp client/.env.example client/.env.development
   ```
   In `server/.env`, set your `JWT_ACCESS_SECRET` (32+ chars), `SEED_ADMIN_EMAIL`, and `SEED_ADMIN_PASSWORD` (12+ chars). Keep `COOKIE_SECURE=false` and `COOKIE_SAME_SITE=lax` locally.

4. **Apply Prisma migrations and seed your Platform Admin**:
   ```bash
   cd server
   npx prisma migrate deploy
   npm run db:seed
   ```
   Always run `npx prisma migrate deploy` before starting the server—the notification outbox worker depends on the `QUEUED` value in `NotificationStatus`.

5. **Run both apps locally**:
   ```bash
   # Terminal 1 (API on http://localhost:5000)
   cd server
   npm run dev

   # Terminal 2 (Client on http://localhost:5173)
   cd client
   npm run dev
   ```

## 4. Your Accounts & Verification Walkthrough

### How Accounts Work
There is no public sign-up page:
- **Platform Admin**: seeded by `npm run db:seed` (`server/seed.js`) using your `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` in `server/.env`. Use this account to log in first.
- **Customer Admin**: created by you when you create an organization in step 1.
- **Team Member**: created by the Customer Admin in step 2 with explicit permissions.

### End-to-End Walkthrough (Local or Production)
1. **Create an organization & Customer Admin**: Sign in as Platform Admin → open **Organizations** → **New organization** → fill workspace details and initial Customer Admin credentials.
2. **Add a Team Member & permissions**: Sign in as that Customer Admin → open **Team management** → **Add member** → select granular permissions (e.g., `ORDER_CREATE`, `ORDER_VIEW`, `ORDER_APPROVE`, `INVOICE_CREATE`, `INVOICE_VIEW`, `INVOICE_APPROVE`, `PAYMENT_RECORD`, `PAYMENT_VIEW`).
3. **Place an order**: Open **Orders** → **New order** → add line items and tax rate → submit (`PENDING`).
4. **Approve the order**: Click **Approve** (`PENDING` → `APPROVED`). This inserts a `QUEUED` `ORDER_APPROVED` notification into the outbox.
5. **Generate & approve an invoice**: Open **Invoices** → **Create invoice** → select the approved order (`DRAFT`; order moves to `INVOICED`) → click **Approve** (`APPROVED`).
6. **Record a partial payment**: Open **Payments** → **Record payment** → pay part of the balance (e.g. `400` on `1000`). Trying to pay above the remaining balance returns `409 Conflict`.
7. **Check reconciliation**: Open **Reconciliation** (tenant) or **Platform reconciliation** (Platform Admin) to verify `Ordered → Invoiced → Paid → Balance Due` (`PARTIALLY_PAID`).
8. **Export CSV**: Click **Export CSV** on Reconciliation or **Reports & analytics** (after testing `userId`, status, date, and search filters + **Clear filters**).
9. **Check notifications**: Open **Notifications** → set a WhatsApp E.164 recipient (e.g. `+919876543210`) → verify `QUEUED` → `SIMULATED`/`SENT`, masked recipient in the table vs full number in the modal, and `Sent` timestamp.
10. **Check audit logs**: Open **Audit logs** → click **View before / after** to inspect standardized `before` / `after` snapshots.

## 5. Roles & Permissions

| Role | Scope | Capabilities |
| --- | --- | --- |
| `PLATFORM_ADMIN` | Cross-tenant | Manage organizations, assign Customer Admins, view all orders (`/platform/orders`), view platform reconciliation & CSV (`/platform/reconciliation`), view platform/org reports, notifications, and audit logs. Cannot mutate tenant orders/invoices/payments. |
| `CUSTOMER_ADMIN` | Single organization | Full access to own organization's orders, invoices, payments, reconciliation, reports, notifications (including WhatsApp recipient setup), audit logs, and team/permission management. |
| `TEAM_MEMBER` | Single organization | Granted a subset of assignable permissions by their Customer Admin (`ORDER_CREATE`, `ORDER_VIEW`, `ORDER_APPROVE`, `INVOICE_CREATE`, `INVOICE_VIEW`, `INVOICE_APPROVE`, `PAYMENT_RECORD`, `PAYMENT_VIEW`). Report endpoints enforce `ORDER_VIEW`, `INVOICE_VIEW`, and `PAYMENT_VIEW` per dataset. |

Team and permission management is done by the Customer Admin role.

## 6. WhatsApp Integration (`SIMULATOR` vs `META`)

LedgerBridge uses the `notifications` table as a durable outbox. Order/payment requests only insert a `QUEUED` row and trigger an immediate non-awaited worker tick; a background worker also polls every 3 seconds using `FOR UPDATE SKIP LOCKED` so slow external API calls never block user requests.

### Provider Modes
- **`NOTIFICATION_PROVIDER=SIMULATOR`** (default, and used by the live demo): Generates a `sim-<uuid>` message ID and sets status to `SIMULATED`. Customer Admins can manually simulate `DELIVERED`, `READ`, or `FAILED` states in the UI.
- **`NOTIFICATION_PROVIDER=META`**: Sends template messages to Meta WhatsApp Cloud API (`https://graph.facebook.com/<META_GRAPH_API_VERSION>/<META_WHATSAPP_PHONE_NUMBER_ID>/messages`).

### Status of the Meta integration
The Meta provider and the delivery webhook are implemented. During testing with Meta's test number, the API accepted the request and a signed status webhook was received and processed, but Meta marked the message as failed with error `131031` (Business Account locked), a restriction on the WhatsApp Business Account itself. For that reason the live demo runs in simulator mode. With an unrestricted account, setting `NOTIFICATION_PROVIDER=META` and the variables below turns on real sending without code changes.

### Required Environment Variables
| Variable | Purpose |
| --- | --- |
| `NOTIFICATION_PROVIDER` | `SIMULATOR` (default) or `META` |
| `META_GRAPH_API_VERSION` | Graph API version (e.g. `v26.0`) |
| `META_WHATSAPP_ACCESS_TOKEN` | Permanent/system-user Cloud API bearer token |
| `META_WHATSAPP_PHONE_NUMBER_ID` | WABA sender phone number ID |
| `META_APP_SECRET` | Used to verify `x-hub-signature-256` HMAC-SHA256 on incoming webhooks |
| `META_WEBHOOK_VERIFY_TOKEN` | Token checked during `GET /api/webhooks/whatsapp` verification |
| `META_WHATSAPP_TEMPLATE_LANGUAGE` | Template language code (default `en_US`) |
| `META_ORDER_TEMPLATE_NAME` | Order template name (default `ledgerbridge_order_update`) |
| `META_PAYMENT_TEMPLATE_NAME` | Payment template name (default `ledgerbridge_payment_recorded`) |

### Templates & Parameters
- **`ledgerbridge_order_update`** (`ORDER_PLACED`, `ORDER_APPROVED`): 4 body text parameters:
  1. Event label (`Order placed` / `Order approved`)
  2. Order number (e.g. `ORD-2026-000001`)
  3. Formatted total (e.g. `INR 1000.00`)
  4. Status (`Pending` / `Approved`)
- **`ledgerbridge_payment_recorded`** (`PAYMENT_RECORDED`): 4 body text parameters:
  1. Invoice number
  2. Formatted amount
  3. Payment mode (`UPI`, `NEFT`, `CHEQUE`, `CASH`)
  4. Reference (or `Not provided`)

### Webhook & Delivery Confirmation
- Configure Meta's webhook callback URL to `https://<your-api-domain>/api/webhooks/whatsapp` with verify token `META_WEBHOOK_VERIFY_TOKEN` and subscribe to the `messages` field.
- An HTTP `200` from Meta's `/messages` endpoint only means Meta accepted the request (`status = SENT`). Actual delivery (`DELIVERED`), read receipts (`READ`), and asynchronous failures (`FAILED`) are confirmed by signed `POST /api/webhooks/whatsapp` callbacks, verified against `META_APP_SECRET` and matched to `META_WHATSAPP_PHONE_NUMBER_ID`.

## 7. Your Deployment & Operations Checklist (Vercel + Render + Neon)

- **Deploy backend and frontend together**:
  - Whenever you push `client/` changes (such as Platform Admin `/platform/orders` and `/platform/reconciliation`), you **must also deploy `server/` to Render** and run `npx prisma migrate deploy` on Neon. If Vercel updates before Render deploys `server/`, `/platform/orders` and `/platform/reconciliation` will return `404 Resource not found.`
- **Backend (Render)**:
  - Build command: `npm install && npx prisma generate && npx prisma migrate deploy`
  - Start command: `npm start`
  - Keep Render + Neon awake on free tier by pointing UptimeRobot (or cron-job.org) at `GET https://ledgerbridge-api-697t.onrender.com/api/health` every **5 minutes** (it runs `SELECT 1` and returns `{ status: "ok", db: "ok" }`).
- **Database (Neon)**:
  - Set `DATABASE_URL` on Render to Neon's **pooled** (`-pooler`) URL; `server/src/database/prisma.js` automatically adds `connect_timeout=30`, `sslmode=require`, `pgbouncer=true`, and `connection_limit=1` at runtime if missing.
  - When running `npx prisma migrate deploy` or `npm run db:seed` manually from your machine against Neon, use Neon's **direct** (non-`-pooler`) URL in `DATABASE_URL`:
    ```bash
    cd server
    # set DATABASE_URL (direct Neon URL), SEED_ADMIN_EMAIL, and SEED_ADMIN_PASSWORD in your terminal, then:
    npx prisma migrate deploy
    npm run db:seed
    ```
- **Frontend (Vercel)**:
  - `client/vercel.json` rewrites `/api/:path*` to `https://ledgerbridge-api-697t.onrender.com/api/:path*`.
  - If Vercel's rewrite proxy times out during cold starts, set `VITE_API_BASE_URL=https://ledgerbridge-api-697t.onrender.com/api` in Vercel so the browser hits Render directly with the 60s login timeout.
- **Required Production Environment Variables on Render**:
  - `NODE_ENV=production`
  - `DATABASE_URL` (Neon pooled URL)
  - `JWT_ACCESS_SECRET` (random 32+ char secret)
  - `FRONTEND_ORIGIN` (your exact Vercel origin, e.g. `https://your-app.vercel.app`)
  - `COOKIE_SECURE=true` (server refuses to start in production without this)
  - `COOKIE_SAME_SITE=none` (required for cross-site Vercel → Render cookies; server logs a warning if not `none`)
  - `NOTIFICATION_PROVIDER` (`SIMULATOR` or `META`, plus `META_*` variables if `META`)

## 8. Known Limitations

- **Single-process outbox worker**: The notification worker runs in-process inside the Node server using a 3-second poll + immediate tick. `FOR UPDATE SKIP LOCKED` keeps multiple instances from sending the same message twice, but there is no separate worker service or dead-letter queue UI beyond `attemptCount` + manual retry up to `NOTIFICATION_MAX_ATTEMPTS` (default `3`).
- **Manual retries**: Failed notifications are retried via `POST /api/notifications/:notificationId/retry` (no automatic exponential backoff scheduler yet).
- **Single currency per transaction**: Orders and invoices default to `INR` without FX conversion; multi-currency reporting/reconciliation keeps totals grouped per currency rather than summing across currencies.
- **Tests**: `server/test/*.test.js` run with `node --test` against an in-memory Prisma harness, so they need no PostgreSQL instance. Database-specific behavior (migrations, row locks, `SKIP LOCKED`) is not covered by them.