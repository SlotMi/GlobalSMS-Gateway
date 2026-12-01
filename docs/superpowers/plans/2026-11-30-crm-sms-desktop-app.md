# CRM & SMS Marketing Automation — Windows Desktop EXE Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a full-featured CRM & SMS Marketing Automation Platform as a native Windows Desktop EXE (Electron + React + SQLite) supporting GSM Modems, Android Phones, SMS APIs, and hybrid multi-SIM routing.

**Architecture:** Electron.js shell with React (Vite) renderer, Node.js main process for all business logic, SQLite (better-sqlite3) as the embedded local database, BullMQ + embedded Redis for the async job queue, and a pluggable Multi-SIM Gateway Manager that abstracts GSM modems (serialport/AT commands), Android phones (ADB), and SMS API providers (Twilio/Vonage/HTTP) behind one unified dispatch interface.

**Tech Stack:** Electron 30+, React 18 + Vite, TypeScript, SQLite (better-sqlite3), BullMQ, serialport, @devicefarmer/adbkit, Twilio SDK, SheetJS (xlsx), electron-builder (Windows NSIS EXE), Vitest, Playwright (E2E)

**Spec:** `C:\Users\Unknown\Desktop\Sender\crm-sms-platform-architecture.md`

---

## Global Constraints

- Target OS: Windows 10 / Windows 11 — 64-bit only
- Node.js ≥ 20 (LTS), npm ≥ 10
- Electron ≥ 30
- React 18, TypeScript 5+
- SQLite via `better-sqlite3` (synchronous, no ORM for core queries; Knex.js for migrations only)
- All IPC between Renderer and Main uses `contextBridge` + typed `ipcMain`/`ipcRenderer` — no `nodeIntegration: true`
- No external server required; app must function offline (except SMS API providers)
- API keys stored in Windows Credential Manager (keytar)
- All SMS sends must check the global opt-out table before dispatch
- Installer: single `.exe` NSIS via electron-builder
- No code outside the `C:\Users\Unknown\Desktop\Sender` workspace

---

## Review Focus

1. **Duplicate SMS dispatch** — idempotency keys must prevent re-sending the same message if the queue crashes and restarts mid-campaign
2. **AT command race conditions** — multiple dispatcher workers sharing a COM port must be guarded by a per-port mutex
3. **Opt-out bypass** — a contact on the STOP list must never receive a message regardless of campaign, segment, or manual send
4. **SQL injection via personalization** — template variable resolution must sanitize all customer field values before interpolation
5. **Windows COM port hot-plug** — modem disconnection during an active campaign must not crash the dispatcher; it must mark the gateway unhealthy and retry via the next available gateway

---

## File & Folder Structure

```
Sender/
├── electron/                    # Electron main process
│   ├── main.ts                  # App entry, window creation
│   ├── preload.ts               # contextBridge IPC surface
│   ├── ipc/                     # IPC handler modules (one per domain)
│   │   ├── auth.ipc.ts
│   │   ├── customers.ipc.ts
│   │   ├── campaigns.ipc.ts
│   │   ├── templates.ipc.ts
│   │   ├── subscriptions.ipc.ts
│   │   ├── billing.ipc.ts
│   │   ├── segments.ipc.ts
│   │   ├── import-export.ipc.ts
│   │   ├── gateways.ipc.ts
│   │   └── analytics.ipc.ts
│   └── workers/                 # Background worker scripts (fork)
│       ├── dispatcher.worker.ts
│       ├── automation.worker.ts
│       ├── billing-scheduler.worker.ts
│       └── dlr-listener.worker.ts
├── src/                         # Renderer — React app
│   ├── main.tsx                 # React entry
│   ├── App.tsx
│   ├── routes.tsx
│   ├── pages/
│   │   ├── Dashboard.tsx
│   │   ├── Customers.tsx
│   │   ├── Campaigns.tsx
│   │   ├── Templates.tsx
│   │   ├── Subscriptions.tsx
│   │   ├── Billing.tsx
│   │   ├── Segments.tsx
│   │   ├── Inbox.tsx            # Two-Way SMS inbox
│   │   ├── Analytics.tsx
│   │   └── Settings/
│   │       ├── Gateways.tsx     # Modem / Android / API config
│   │       ├── Users.tsx
│   │       └── Account.tsx
│   ├── components/              # Shared UI components
│   ├── hooks/                   # Custom React hooks
│   ├── store/                   # Zustand global state
│   └── api/                     # IPC call wrappers (renderer → main)
├── core/                        # Business logic (pure Node.js, no Electron deps)
│   ├── db/
│   │   ├── database.ts          # SQLite connection + migrations runner
│   │   ├── migrations/          # Knex migration files (001_initial.ts …)
│   │   └── repositories/        # One repository per entity
│   │       ├── customers.repo.ts
│   │       ├── campaigns.repo.ts
│   │       ├── messages.repo.ts
│   │       ├── templates.repo.ts
│   │       ├── subscriptions.repo.ts
│   │       ├── billing.repo.ts
│   │       ├── segments.repo.ts
│   │       ├── gateways.repo.ts
│   │       └── users.repo.ts
│   ├── services/
│   │   ├── auth.service.ts
│   │   ├── customers.service.ts
│   │   ├── campaigns.service.ts
│   │   ├── templates.service.ts
│   │   ├── personalization.service.ts
│   │   ├── subscriptions.service.ts
│   │   ├── billing.service.ts
│   │   ├── segments.service.ts
│   │   ├── import-export.service.ts
│   │   ├── automation.service.ts
│   │   └── analytics.service.ts
│   └── gateway/                 # Multi-SIM Gateway Manager
│       ├── gateway-manager.ts   # Abstraction + routing + failover
│       ├── gsm-modem.gateway.ts # serialport + AT commands
│       ├── android.gateway.ts   # ADB via adbkit
│       ├── api.gateway.ts       # HTTP SMS API (Twilio/Vonage/custom)
│       ├── dlr-server.ts        # Local HTTP server for API DLR webhooks
│       └── opt-out.service.ts   # Global STOP list check
├── tests/
│   ├── unit/                    # Vitest unit tests (pure logic)
│   └── e2e/                     # Playwright E2E tests
├── build/                       # electron-builder output
├── docs/
│   └── superpowers/plans/
│       └── 2026-11-30-crm-sms-desktop-app.md   ← this file
├── package.json
├── vite.config.ts
├── electron-builder.config.ts
├── tsconfig.json
└── knexfile.ts
```

---

## Task 0 — Project Scaffold & Toolchain

**Brief:** Initialize the Electron + React + TypeScript + Vite monorepo. No feature code — only the shell that lets all subsequent tasks build inside it.

**Deliverable:** `npm run dev` opens an Electron window showing "CRM & SMS Platform — Ready"; `npm run build` produces a Windows EXE installer.

**Steps:**
- [ ] `cd C:\Users\Unknown\Desktop\Sender`
- [ ] `npm init -y`
- [ ] Install core deps: `electron`, `react`, `react-dom`, `typescript`, `vite`, `@vitejs/plugin-react`, `electron-builder`, `concurrently`, `cross-env`, `wait-on`
- [ ] Install type defs: `@types/react`, `@types/react-dom`, `@types/node`
- [ ] Create `tsconfig.json` (strict, paths: `~/*` → `src/*`, `@core/*` → `core/*`, `@electron/*` → `electron/*`)
- [ ] Create `vite.config.ts` (renderer build, outDir: `dist/renderer`)
- [ ] Create `electron/main.ts` — creates `BrowserWindow`, loads `dist/renderer/index.html` or `http://localhost:5173` in dev
- [ ] Create `electron/preload.ts` — empty `contextBridge.exposeInMainWorld('api', {})` for now
- [ ] Create `src/main.tsx`, `src/App.tsx` — renders "CRM & SMS Platform — Ready"
- [ ] Add `package.json` scripts: `dev`, `build`, `build:renderer`, `build:electron`, `test`
- [ ] Create `electron-builder.config.ts`: target `nsis`, win x64, appId `com.sender.crm`
- [ ] Run `npm run dev` — verify Electron window opens with placeholder text
- [ ] Write smoke test: `tests/unit/scaffold.test.ts` — imports `package.json` and asserts `name === "sender-crm"`
- [ ] Run `npx vitest run` — watch it fail, then pass
- [ ] Commit: `chore: project scaffold — Electron + React + Vite + TypeScript`

**Expected output of `npm run dev`:** Electron window opens, title bar shows "CRM & SMS Platform"
**Test command:** `npx vitest run tests/unit/scaffold.test.ts`

---

## Task 1 — Database Layer (SQLite + Migrations)

**Brief:** Set up the embedded SQLite database with Knex.js migrations, connection singleton, and typed repositories for all core entities.

**Deliverable:** `core/db/database.ts` exports a singleton DB; running `npm run db:migrate` creates all tables; each repository has a passing unit test with an in-memory SQLite instance.

**Dependencies:** Task 0

**Steps:**
- [ ] Install: `better-sqlite3`, `knex`, `@types/better-sqlite3`
- [ ] Create `knexfile.ts` — dev: `userData/crm.db`, test: `:memory:`
- [ ] Create `core/db/database.ts` — singleton `better-sqlite3` connection, WAL mode enabled, foreign keys ON
- [ ] Write failing test: `tests/unit/db/database.test.ts` — connects to `:memory:`, runs a `SELECT 1`, asserts result
- [ ] Run test → RED
- [ ] Implement `database.ts` → run test → GREEN
- [ ] Create migration `001_initial.ts`: tables — `accounts`, `users`, `customers`, `segments`, `subscription_plans`, `subscriptions`, `billing_records`, `templates`, `campaigns`, `sms_messages`, `sms_gateways`, `opt_out_list`, `automation_rules`, `audit_log`
- [ ] Create `002_indexes.ts`: indexes on `customers.phone`, `sms_messages.campaign_id`, `sms_messages.status`, `subscriptions.next_billing_date`
- [ ] Write failing test: `tests/unit/db/migrations.test.ts` — runs all migrations on `:memory:`, queries `sqlite_master` for each expected table
- [ ] Run → RED → implement → GREEN
- [ ] Create repositories (one file each): `customers.repo.ts`, `campaigns.repo.ts`, `messages.repo.ts`, `templates.repo.ts`, `subscriptions.repo.ts`, `billing.repo.ts`, `segments.repo.ts`, `gateways.repo.ts`, `users.repo.ts`
- [ ] Write unit test for each repo: insert, findById, update, delete on `:memory:`
- [ ] Run all → GREEN
- [ ] Commit: `feat(db): SQLite schema, migrations, and typed repositories`

**Test command:** `npx vitest run tests/unit/db/`

---

## Task 2 — Auth & RBAC

**Brief:** Local authentication (username + password, bcrypt), session tokens (in-memory Map keyed by token UUID), and RBAC middleware that checks role permissions before any IPC handler executes.

**Deliverable:** `core/services/auth.service.ts` with login, logout, validateSession, hasPermission; IPC handlers in `electron/ipc/auth.ipc.ts`; passing unit tests covering wrong password, expired session, and permission denial.

**Dependencies:** Task 1

**Roles & Permissions matrix:**

| Role | Permissions |
|---|---|
| `super_admin` | ALL |
| `account_admin` | own-account ALL |
| `manager` | campaigns:*, contacts:*, templates:* |
| `operator` | contacts:read, contacts:update, sms:send |
| `agent` | contacts:read, sms:read |

**Steps:**
- [ ] Install: `bcryptjs`, `uuid`, `@types/bcryptjs`
- [ ] Install: `keytar` (Windows Credential Manager for API key storage)
- [ ] Write failing tests for `auth.service.ts`: correct login returns token, wrong password returns null, expired session (TTL mock) returns null, `hasPermission('agent', 'campaigns:create')` returns false
- [ ] Implement `auth.service.ts` — in-memory session Map, 8h TTL, bcrypt compare
- [ ] Run → RED → implement → GREEN
- [ ] Create `electron/ipc/auth.ipc.ts` — registers `auth:login`, `auth:logout`, `auth:checkSession` on `ipcMain`
- [ ] Create RBAC middleware `core/services/rbac.ts` — `requirePermission(token, permission)` throws `ForbiddenError` if denied
- [ ] Write failing test: RBAC blocks `agent` from `campaigns:create`
- [ ] Run → RED → implement → GREEN
- [ ] Add IPC surface to `preload.ts`: `api.auth.login(email, password)`, `api.auth.logout()`, `api.auth.checkSession()`
- [ ] Write failing test: login page renders login form, submitting wrong credentials shows error (Playwright or React Testing Library)
- [ ] Run → RED → implement Login page component → GREEN
- [ ] Commit: `feat(auth): local auth, session management, and RBAC`

**Test command:** `npx vitest run tests/unit/auth/`

---

## Task 3 — Customer Management (CRM)

**Brief:** Full CRUD for customers with custom fields (stored as JSON text), search, filtering, communication history log, and activity tracking.

**Deliverable:** `core/services/customers.service.ts`, IPC handlers, React `Customers.tsx` page with table, search bar, add/edit/delete, and history drawer. Passing unit tests for service layer.

**Dependencies:** Tasks 1, 2

**Steps:**
- [ ] Write failing tests for `customers.service.ts`: create, findById, search by phone/name, update custom fields, soft-delete, list communication history
- [ ] Implement `customers.service.ts`
- [ ] Run → RED → implement → GREEN
- [ ] Create `electron/ipc/customers.ipc.ts` — RBAC-guarded handlers for all operations
- [ ] Add customer IPC surface to `preload.ts`
- [ ] Build `Customers.tsx`: data table (virtual scroll for large lists), search input, add/edit modal, delete confirm, history side-drawer
- [ ] Write Playwright E2E: open app → navigate to Customers → add customer → verify in table
- [ ] Run → GREEN
- [ ] Commit: `feat(crm): customer management — CRUD, search, history`

**Test command:** `npx vitest run tests/unit/customers/`

---

## Task 4 — Contact Import / Export (CSV & Excel)

**Brief:** Import contacts from CSV or Excel (.xlsx) files with validation, deduplication by phone, and an import summary report. Export contacts to CSV or Excel with column selection.

**Deliverable:** `core/services/import-export.service.ts`, IPC handlers, Import/Export buttons on the Customers page with file picker dialog and progress bar.

**Dependencies:** Task 3

**Steps:**
- [ ] Install: `xlsx` (SheetJS), `csv-parse`, `csv-stringify`
- [ ] Write failing tests: parse a 3-row CSV → returns 3 customer objects; parse .xlsx with duplicate phone → deduplication report shows 1 duplicate; parse row with missing phone → validation error
- [ ] Implement `import-export.service.ts`: `importFromFile(filePath)`, `exportToFile(format, filters)`
- [ ] Run → RED → implement → GREEN
- [ ] Create IPC handlers — use `dialog.showOpenDialog` for file picker, `dialog.showSaveDialog` for export
- [ ] Add progress reporting via `webContents.send('import:progress', {done, total})`
- [ ] Update `Customers.tsx` with Import and Export buttons, progress bar, result modal
- [ ] Write test: import 100-row CSV → all 100 appear in DB; export same → downloaded file has 100 rows
- [ ] Run → GREEN
- [ ] Commit: `feat(import-export): CSV and Excel contact import/export with validation`

**Test command:** `npx vitest run tests/unit/import-export/`

---

## Task 5 — Segmentation Engine

**Brief:** Create named segments with rule-based membership (field conditions: phone contains, subscription status equals, custom field equals, etc.). Segment membership is evaluated on-demand and cached in-memory (LRU, 15min TTL).

**Deliverable:** `core/services/segments.service.ts` with `evaluateSegment(segmentId)` → returns `Customer[]`; React `Segments.tsx` page with segment builder UI.

**Dependencies:** Tasks 3, 1

**Steps:**
- [ ] Install: `lru-cache`
- [ ] Define segment rule schema (stored as JSON in `segments.rules`): `{ operator: 'AND'|'OR', conditions: [{field, op, value}] }`
- [ ] Write failing tests: segment with `{field:'subscription_status', op:'eq', value:'active'}` → returns only active-subscription customers; AND of 2 conditions; cache invalidates after 15min (use fake timers)
- [ ] Implement `segments.service.ts`
- [ ] Run → RED → implement → GREEN
- [ ] Create IPC handlers
- [ ] Build `Segments.tsx`: segment list, rule builder (add condition rows, AND/OR toggle), preview member count
- [ ] Commit: `feat(segments): rule-based segmentation with LRU cache`

**Test command:** `npx vitest run tests/unit/segments/`

---

## Task 6 — SMS Templates & Personalization

**Brief:** Reusable SMS templates with versioning. Personalization resolves `{{first_name}}`, `{{last_name}}`, `{{phone}}`, `{{plan_name}}`, `{{amount}}`, `{{renewal_date}}`, and any `{{custom.*}}` field. Sanitization prevents injection via customer data.

**Deliverable:** `core/services/templates.service.ts`, `core/services/personalization.service.ts`, IPC handlers, `Templates.tsx` page with editor, variable picker, and preview panel.

**Dependencies:** Tasks 1, 3

**Steps:**
- [ ] Write failing tests: resolve `Hello {{first_name}}` with `{first_name:'Ali'}` → `Hello Ali`; unknown variable `{{not_exist}}` → left as empty string; malicious value `{{first_name}}` = `'; DROP TABLE customers; --` → stored as literal, not executed
- [ ] Implement `personalization.service.ts` — regex-based variable resolution, whitelist of allowed variable names, sanitize to plain text
- [ ] Run → RED → implement → GREEN
- [ ] Implement `templates.service.ts`: CRUD with version incrementing on update
- [ ] Create IPC handlers
- [ ] Build `Templates.tsx`: list, create/edit form with character counter (160/SMS), variable picker chips, live preview with sample data
- [ ] Commit: `feat(templates): SMS templates with versioning and safe personalization`

**Test command:** `npx vitest run tests/unit/templates/`

---

## Task 7 — Multi-SIM Gateway Manager

**Brief:** The core abstraction layer. Manages a pool of gateways (GSM Modem, Android, API), routes outbound messages via priority/round-robin, tracks health (healthy/degraded/offline), enforces per-gateway rate limits, and retries failed sends via the next healthy gateway.

**Deliverable:** `core/gateway/gateway-manager.ts` with `send(message)` → `{status, gateway_used, message_id}`; gateway health check loop; opt-out check before every send; passing unit tests with mock gateways.

**Dependencies:** Task 1

**Sub-components:**

### 7a — GSM Modem Gateway (AT Commands)
- [ ] Install: `serialport`, `@serialport/parser-readline`
- [ ] Write failing test: mock SerialPort emits `+CMGS: 1\r\nOK` → `send()` resolves `{status:'sent'}`; mock emits `ERROR` → resolves `{status:'failed', error:'AT_ERROR'}`
- [ ] Implement `gsm-modem.gateway.ts`: open COM port, send `AT+CMGF=1` (text mode), `AT+CMGS="<phone>"`, write message body + Ctrl-Z, parse response
- [ ] Add per-port mutex (one send at a time per COM port)
- [ ] Handle disconnect: catch SerialPort `close` event → mark gateway `offline`
- [ ] Run → RED → implement → GREEN

### 7b — Android Phone Gateway (ADB)
- [ ] Install: `@devicefarmer/adbkit`
- [ ] Write failing test: mock ADB device sends SMS → resolves `{status:'sent'}`; device offline → `{status:'failed'}`
- [ ] Implement `android.gateway.ts`: connect via ADB, use `adb shell am start -a android.intent.action.SENDTO` or SMS Gateway APK HTTP API
- [ ] Run → RED → implement → GREEN

### 7c — SMS API Gateway (HTTP)
- [ ] Install: `twilio`, `axios`
- [ ] Write failing test: mock HTTP 200 from Twilio-compatible endpoint → `{status:'sent'}`; mock HTTP 429 → `{status:'rate_limited'}`, `{status:'failed'}` on 500
- [ ] Implement `api.gateway.ts`: supports Twilio SDK, Vonage, and generic HTTP POST with configurable auth (Bearer, Basic, HMAC)
- [ ] Run → RED → implement → GREEN

### 7d — Gateway Manager Orchestration
- [ ] Write failing tests: `opt-out.service.ts` check blocks send for phone in opt-out list; routing picks gateway by priority; failover skips degraded gateway; idempotency key prevents duplicate send within 24h (using in-memory Map for tests)
- [ ] Implement `gateway-manager.ts`: priority-ordered gateway list, health check every 30s, rate-limit counter per gateway (sliding window), idempotency key cache, opt-out check as first gate
- [ ] Implement `opt-out.service.ts`: reads from `opt_out_list` table; keyword `STOP`/`UNSUBSCRIBE`/`CANCEL` in inbound message auto-adds to list
- [ ] Create `electron/ipc/gateways.ipc.ts`: list gateways, add, remove, test-connection, scan-com-ports
- [ ] Build `Settings/Gateways.tsx`: list configured gateways with health indicators, add modem (COM port picker), add Android (detected via ADB), add API (provider selector + API key form stored in Credential Manager)
- [ ] Run all gateway tests → GREEN
- [ ] Commit: `feat(gateway): Multi-SIM Gateway Manager — modem, Android, API, failover, opt-out`

**Test command:** `npx vitest run tests/unit/gateway/`

---

## Task 8 — SMS Campaigns & Bulk Dispatcher

**Brief:** Campaign creation targeting a segment or contact list, job queue (BullMQ), background dispatcher worker that reads jobs and calls Gateway Manager, delivery status tracking, and auto-retry on failure.

**Deliverable:** Campaign CRUD, `campaigns.service.ts`, `dispatcher.worker.ts` (runs as Electron fork), `Campaigns.tsx` page with launch, schedule, pause, and stats. Passing tests for queue logic and retry.

**Dependencies:** Tasks 5, 6, 7

**Steps:**
- [ ] Install: `bullmq`, `ioredis` (or use `better-queue` for local queue without Redis — **Ruling:** use `better-queue` with SQLite backing for MVP to avoid Redis dependency; switch to BullMQ if volume demands)
- [ ] Write failing tests: enqueue 3 messages → dispatcher processes all 3 in order; message fails → retry count increments, re-enqueued after delay; retry count exceeds max → status set to `permanently_failed`
- [ ] Implement `core/services/campaigns.service.ts`: create campaign, resolve segment members, enqueue one job per message with idempotency key
- [ ] Implement `electron/workers/dispatcher.worker.ts`: reads queue, calls `gateway-manager.send()`, updates `sms_messages` status in DB
- [ ] Spawn dispatcher as `electron.fork` from main process on app start
- [ ] Create IPC: `campaigns:create`, `campaigns:launch`, `campaigns:schedule`, `campaigns:pause`, `campaigns:getStats`
- [ ] Build `Campaigns.tsx`: list, create wizard (name → template → segment → schedule/send now), stats panel (sent/delivered/failed donut chart), pause/resume button
- [ ] Write failing test: schedule campaign at T+2min → messages not sent before T+2min, sent after
- [ ] Run → RED → implement cron-based scheduler → GREEN
- [ ] Commit: `feat(campaigns): campaign builder, bulk dispatcher, scheduling, retry`

**Test command:** `npx vitest run tests/unit/campaigns/`

---

## Task 9 — Two-Way SMS & DLR Handling

**Brief:** Inbound messages from modems (AT+CMGL polling or CNMI unsolicited), Android APK callbacks, and SMS API webhooks (local Express server). DLR callbacks update message status. Inbound replies stored in conversation thread per customer. Opt-out keyword processing.

**Deliverable:** `electron/workers/dlr-listener.worker.ts`, `core/gateway/dlr-server.ts` (Express on port 7788 for API webhooks), `Inbox.tsx` conversation UI.

**Dependencies:** Tasks 7, 3

**Steps:**
- [ ] Install: `express`, `@types/express`
- [ ] Write failing tests: DLR event with `{message_id, status:'delivered'}` → `sms_messages` row updated; inbound with text `STOP` → phone added to `opt_out_list`; inbound reply → `customer_messages` row created with direction `inbound`
- [ ] Implement `dlr-listener.worker.ts`: subscribes to DLR events from gateway-manager, writes to DB, emits `sms:dlr` and `sms:inbound` IPC events to renderer
- [ ] Implement `dlr-server.ts`: Express POST `/dlr` and POST `/inbound` endpoints for API provider webhooks; validates signature (HMAC-SHA256) for Twilio; routes event to dlr-listener
- [ ] Implement AT-command inbound polling: every 15s, `AT+CMGL="ALL"` on each modem, parse messages, delete from modem memory after processing
- [ ] Build `Inbox.tsx`: conversation list (grouped by customer phone), message thread (chat-bubble style), reply input field (triggers `sms:send` IPC for single message)
- [ ] Write Playwright E2E: simulate inbound → appears in Inbox
- [ ] Commit: `feat(two-way): inbound SMS, DLR processing, opt-out, inbox UI`

**Test command:** `npx vitest run tests/unit/dlr/`

---

## Task 10 — Subscriptions & Billing

**Brief:** Subscription plan management, customer subscription lifecycle (active/paused/cancelled/expired), recurring billing record creation, payment tracking, and billing history.

**Deliverable:** `core/services/subscriptions.service.ts`, `core/services/billing.service.ts`, IPC handlers, `Subscriptions.tsx` and `Billing.tsx` pages.

**Dependencies:** Tasks 1, 3

**Steps:**
- [ ] Write failing tests: create plan, subscribe customer, next_billing_date computed correctly for monthly/annual; `renewSubscription()` creates billing record and advances next_billing_date; `cancelSubscription()` sets status=`cancelled`; overdue billing record (past due_date, status=`unpaid`) found by `findOverdueInvoices()`
- [ ] Implement `subscriptions.service.ts` and `billing.service.ts`
- [ ] Run → RED → implement → GREEN
- [ ] Create IPC handlers
- [ ] Build `Subscriptions.tsx`: plan list, subscribe customer modal, subscription status badges, cancel/pause actions
- [ ] Build `Billing.tsx`: invoice list with status filters, mark-paid action, overdue alert banner
- [ ] Commit: `feat(subscriptions): subscription plans, billing lifecycle, payment tracking`

**Test command:** `npx vitest run tests/unit/subscriptions/`

---

## Task 11 — Automation Engine

**Brief:** Event-driven automation flows: trigger (subscription expires, payment overdue, keyword reply) → condition check → action (send SMS, wait N days, add to segment). `automation.worker.ts` runs in background, evaluates rules against queued events.

**Deliverable:** `core/services/automation.service.ts`, `electron/workers/automation.worker.ts`, `automation_rules` table rows, automation builder UI in `Settings`.

**Dependencies:** Tasks 7, 8, 10

**Triggers supported (MVP):**
- `subscription.expiring_in_days` (N = 3, 1, 0)
- `billing.overdue`
- `subscription.renewed`
- `sms.inbound_keyword` (matches keyword)

**Actions supported (MVP):**
- `sms.send` (with template + personalization)
- `wait` (N days)
- `segment.add` / `segment.remove`

**Steps:**
- [ ] Write failing tests: rule with trigger `subscription.expiring_in_days=1` fires for 1 customer → 1 SMS job enqueued; rule with condition `plan_name=Gold` → only Gold customers triggered; `wait` action delays next action by N days
- [ ] Implement `automation.service.ts`: evaluate rules, sequence actions, persist execution state in `automation_runs` table
- [ ] Implement `automation.worker.ts`: runs every 1min via setInterval, calls `automation.service.evaluatePendingRules()`
- [ ] Wire trigger events: billing-scheduler posts `billing.overdue` event; dlr-listener posts `sms.inbound_keyword` event
- [ ] Build Automation Rules page: list rules, create rule (trigger picker → condition rows → action steps)
- [ ] Commit: `feat(automation): event-driven automation flows — triggers, conditions, actions`

**Test command:** `npx vitest run tests/unit/automation/`

---

## Task 12 — Billing Scheduler Worker

**Brief:** Background cron worker that checks subscriptions due for renewal, creates billing records, fires automation triggers, and sends subscription reminder SMS for expiring-in-3d, expiring-in-1d, and expired subscriptions.

**Deliverable:** `electron/workers/billing-scheduler.worker.ts` running every 1h (configurable); passing tests with fake date/time.

**Dependencies:** Tasks 10, 11

**Steps:**
- [ ] Write failing tests (fake timers): at T=today, 3 customers expire in 3 days → 3 `subscription.expiring_in_days=3` events fired; 1 customer expired yesterday → `subscription.expired` event fired and status set to `expired`
- [ ] Implement `billing-scheduler.worker.ts`: query expiring subs, emit events to automation engine, create overdue billing records, log to `audit_log`
- [ ] Run → RED → implement → GREEN
- [ ] Commit: `feat(billing-scheduler): automated subscription lifecycle and renewal alerts`

**Test command:** `npx vitest run tests/unit/billing-scheduler/`

---

## Task 13 — Analytics & Reports

**Brief:** In-app analytics computed directly from SQLite (no external warehouse for MVP). Dashboard KPIs, campaign performance charts, subscription metrics (MRR, churn), SMS delivery rate by gateway.

**Deliverable:** `core/services/analytics.service.ts`, `Analytics.tsx` page with charts (Recharts), exportable PDF/CSV reports.

**Dependencies:** Tasks 8, 10, 9

**KPIs computed:**
- Campaign: sent, delivered, failed, delivery rate %, opt-out count
- Subscription: active count, MRR (sum of active plan prices), new this month, churned this month
- SMS Gateway: messages per gateway, delivery rate per gateway, avg latency
- CRM: total customers, new this month, customers with active subscriptions

**Steps:**
- [ ] Install: `recharts`, `@react-pdf/renderer`
- [ ] Write failing tests: `getCampaignStats(campaignId)` → correct counts from seeded data; `getMRR()` → sum of active plans; `getDeliveryRateByGateway()` → per-gateway percentage
- [ ] Implement `analytics.service.ts` — raw SQL queries via better-sqlite3 for performance
- [ ] Run → RED → implement → GREEN
- [ ] Build `Analytics.tsx`: tab per category (Campaign / Subscription / SMS / CRM), date-range picker, Recharts bar/line/donut charts, Export CSV and Export PDF buttons
- [ ] Commit: `feat(analytics): KPI dashboard, campaign stats, subscription metrics, gateway reports`

**Test command:** `npx vitest run tests/unit/analytics/`

---

## Task 14 — Windows EXE Installer & Auto-Updater

**Brief:** Configure electron-builder for Windows NSIS one-click installer. Add silent auto-updater (electron-updater) that checks a configured update URL on app launch and installs in background. Add app tray icon with quick actions.

**Deliverable:** `build/` contains `Sender-CRM-Setup-1.0.0.exe`; running the EXE installs the app to `%LOCALAPPDATA%\Sender CRM`; app auto-updates on next launch if new version available; system tray icon shows with Open/Quit menu.

**Dependencies:** All previous tasks

**Steps:**
- [ ] Install: `electron-updater`
- [ ] Configure `electron-builder.config.ts`: appId, productName, win.target=nsis, artifactName, publish provider (generic HTTP or GitHub)
- [ ] Add `nsis` config: oneClick=true, allowToChangeInstallationDirectory=false, installerIcon, uninstallerIcon
- [ ] Implement auto-updater in `main.ts`: on `app.ready`, call `autoUpdater.checkForUpdatesAndNotify()`; show update notification via `BrowserWindow` dialog
- [ ] Add system tray icon: `Tray` with context menu (Open, Quit); minimize to tray on window close
- [ ] Run `npm run build` — verify `.exe` produced in `build/`
- [ ] Install the EXE in a clean Windows directory (or test dir) — verify app launches
- [ ] Commit: `feat(build): Windows NSIS EXE installer, auto-updater, system tray`

**Test command:** `npm run build` exits code 0 and `build/*.exe` exists

---

## Task 15 — Final Integration & Polish

**Brief:** Seed data for first-run experience, onboarding wizard (create first gateway, import first contacts, create first campaign), error boundaries in UI, global loading states, toast notification system.

**Deliverable:** A fresh install walks the user through setup in < 5 minutes. All UI pages have error states and loading spinners. No unhandled rejections in main process logs.

**Dependencies:** All previous tasks

**Steps:**
- [ ] Add first-run detection (flag in SQLite `app_config` table)
- [ ] Build onboarding wizard: Step 1 — Add SMS Gateway; Step 2 — Import Contacts (or add manually); Step 3 — Create first campaign; Step 4 — Done
- [ ] Install: `react-hot-toast` or `sonner` for toast notifications
- [ ] Add React Error Boundary component wrapping each page
- [ ] Add global unhandled rejection handler in `main.ts` → logs to electron-log
- [ ] Write Playwright E2E: full flow — open app → onboarding → add modem → import 5 contacts → create campaign → launch → verify 5 messages enqueued
- [ ] Run → RED → fix → GREEN
- [ ] Commit: `feat(ux): onboarding wizard, error boundaries, toast notifications, first-run setup`

**Test command:** `npx playwright test`

---

## Interface Summary (Task → Task dependencies)

| Consumer Task | Produces | Producer Task |
|---|---|---|
| Task 2 (Auth) | DB connection + user repo | Task 1 |
| Task 3 (CRM) | customer repo, auth RBAC | Tasks 1, 2 |
| Task 4 (Import) | customer service | Task 3 |
| Task 5 (Segments) | customer repo | Task 3 |
| Task 6 (Templates) | customer fields schema | Task 3 |
| Task 7 (Gateway) | gateway repo, opt-out table | Task 1 |
| Task 8 (Campaigns) | segments, templates, gateway-manager | Tasks 5, 6, 7 |
| Task 9 (Two-Way) | gateway-manager, customer repo | Tasks 7, 3 |
| Task 10 (Subscriptions) | customer repo, billing repo | Tasks 1, 3 |
| Task 11 (Automation) | campaigns service, gateway-manager | Tasks 7, 8, 10 |
| Task 12 (Billing Sched) | subscriptions service, automation | Tasks 10, 11 |
| Task 13 (Analytics) | all repos (read-only) | Tasks 8, 9, 10 |
| Task 14 (Build) | complete app | All |
| Task 15 (Polish) | all pages and services | All |
