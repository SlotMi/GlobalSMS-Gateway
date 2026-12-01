# CRM & SMS Marketing Automation Platform
## System Architecture & Design Blueprint

---

## Table of Contents
1. [Platform Overview](#platform-overview)
2. [Platform Type & Delivery](#platform-type--delivery)
3. [SMS Sending Methods](#sms-sending-methods)
4. [Feature Modules](#feature-modules)
5. [System Architecture](#system-architecture)
6. [Core Architecture Flows](#core-architecture-flows)
7. [Data Architecture](#data-architecture)
8. [Application Layers](#application-layers)
9. [Technology Stack](#technology-stack)
10. [Security & Compliance](#security--compliance)
11. [MVP Roadmap](#mvp-roadmap)

---

## Platform Overview

A full-featured **CRM & SMS Marketing Automation Platform** delivered as a **native Windows Desktop Application (EXE)**, combining customer relationship management, subscription billing, and multi-channel SMS delivery into a single installable program — no browser, no server, no internet required for core operations.

> [!IMPORTANT]
> **Platform Type:** Windows Desktop EXE Application
> **Target OS:** Windows 10 / Windows 11 (64-bit) only
> **Distribution:** Single installer (.exe / .msi) — offline capable

---

## Platform Type & Delivery

### Delivery Format

| Property | Decision |
|---|---|
| **App Type** | Native Windows Desktop Application |
| **Package Format** | `.exe` installer (NSIS or Squirrel) |
| **Target OS** | Windows 10 / Windows 11 — 64-bit only |
| **Internet Required?** | Optional — only for SMS API providers and updates |
| **Local Database** | Embedded SQLite (single-user) or local PostgreSQL (multi-user) |
| **UI Framework** | Electron.js + React (renders as native window) |
| **Background Services** | Local background workers bundled inside the EXE |
| **Auto-Update** | Built-in updater via GitHub Releases or private update server |

### Application Window Layout

```mermaid
flowchart TD
    subgraph EXE["🖥️ Windows Desktop Application (EXE)"]
        subgraph UI["Renderer Process — React UI"]
            NAV["Sidebar Navigation"]
            DASH["Dashboard / Home"]
            CRM_UI["CRM — Customers & Leads"]
            CAMP_UI["Campaigns & Templates"]
            SUB_UI["Subscriptions & Billing"]
            AUTO_UI["Automation Flows"]
            SMS_UI["SMS Inbox / Two-Way"]
            REP_UI["Reports & Analytics"]
            SET_UI["Settings & Integrations"]
        end

        subgraph MAIN["Main Process — Node.js (Electron)"]
            CRM_SVC["CRM Service"]
            CAMP_SVC["Campaign Service"]
            SUB_SVC["Subscription & Billing Service"]
            AUTO_SVC["Automation Engine"]
            IMEX_SVC["Import / Export Service"]
            AUTH_SVC["Auth & RBAC"]
            SCHED["Scheduler (Cron Jobs)"]
        end

        subgraph WORKERS["Background Workers (Bundled)"]
            DISP["SMS Dispatcher Worker"]
            DLR_H["DLR & Inbound Handler"]
            BILL_W["Billing Scheduler"]
            AUTO_W["Automation Trigger Worker"]
        end

        subgraph DATA["Local Data Layer"]
            DB["SQLite / Local PostgreSQL"]
            QUEUE["In-process Queue (Bull / BullMQ)"]
            CACHE["In-memory Cache (LRU)"]
            FILES["Local File Storage (CSV / Excel)"]
        end
    end

    subgraph GATEWAY["SMS Gateway Layer (External or Local)"]
        GSM_GW["GSM Modem Manager"]
        AND_GW["Android Phone Manager"]
        API_GW["SMS API Connector"]
        SIM_ROT["SIM Rotation & Failover"]
    end

    UI --> MAIN
    MAIN --> WORKERS
    MAIN --> DATA
    WORKERS --> DATA
    WORKERS --> GATEWAY
    GATEWAY --> EXTERNAL

    subgraph EXTERNAL["External / Hardware"]
        MODEM["GSM Modems (USB)"]
        PHONE["Android Phones (USB / Wi-Fi)"]
        TWILIO["Twilio / SMS API"]
    end
```

---

## SMS Sending Methods

The platform supports **4 SMS sending methods** that can be used individually or combined simultaneously. The **Multi-SIM Gateway Manager** abstracts all methods behind a unified interface.

### Method 1 — GSM Modem / SIM Cards

```mermaid
flowchart LR
    DISP["SMS Dispatcher"] --> GSM_MGR["GSM Modem Manager"]
    GSM_MGR --> SIM1["SIM Slot 1\n(Modem A)"]
    GSM_MGR --> SIM2["SIM Slot 2\n(Modem B)"]
    GSM_MGR --> SIM3["SIM Slot N\n(Modem N)"]
    SIM1 --> NET1["Mobile Network 1"]
    SIM2 --> NET2["Mobile Network 2"]
    SIM3 --> NET3["Mobile Network N"]
```

| Property | Detail |
|---|---|
| **Connection** | USB Serial Port (COM port on Windows) |
| **Protocol** | AT Commands over serial |
| **Modem Types** | Huawei E3372, Sierra Wireless, Waveshare GSM HAT, any AT-compatible modem |
| **Multi-SIM** | Multiple modems plugged simultaneously via USB hub |
| **SIM Rotation** | Round-robin or load-balanced across SIM slots |
| **Rate Limiting** | Configurable per SIM (messages/minute) |
| **Cost** | Lowest — uses local mobile operator rates |
| **Internet needed?** | ❌ No — fully offline |
| **DLR Support** | ✅ Via AT+CNMI unsolicited result codes |
| **Two-Way SMS** | ✅ Inbound messages read via AT+CMGL |

---

### Method 2 — Android Phones

```mermaid
flowchart LR
    DISP["SMS Dispatcher"] --> AND_MGR["Android Phone Manager"]
    AND_MGR --> ADB["ADB Bridge\n(USB / Wi-Fi)"]
    ADB --> PH1["Android Phone 1"]
    ADB --> PH2["Android Phone 2"]
    ADB --> PH3["Android Phone N"]
    PH1 --> NET["Mobile Network"]
    PH2 --> NET
    PH3 --> NET
```

| Property | Detail |
|---|---|
| **Connection** | ADB over USB or ADB over Wi-Fi (same LAN) |
| **App on Phone** | SMS Gateway APK installed on Android device |
| **Multi-Phone** | Multiple Android devices simultaneously |
| **Phone Types** | Any Android phone with USB debugging enabled |
| **SIM per Phone** | 1 or 2 SIMs per phone (dual-SIM supported) |
| **Cost** | Low — uses phone operator rates |
| **Internet needed?** | ❌ No for sending — optional for Wi-Fi ADB |
| **DLR Support** | ✅ Via SMS Gateway APK callbacks |
| **Two-Way SMS** | ✅ Inbound routed via APK to desktop app |

---

### Method 3 — SMS API (e.g., Twilio)

```mermaid
flowchart LR
    DISP["SMS Dispatcher"] --> API_MGR["SMS API Connector"]
    API_MGR --> TWILIO["Twilio"]
    API_MGR --> VONAGE["Vonage / Nexmo"]
    API_MGR --> AT["Africa's Talking"]
    API_MGR --> CUSTOM["Custom SMSC / HTTP API"]
    TWILIO --> NET["Global Mobile Networks"]
    VONAGE --> NET
    AT --> NET
    CUSTOM --> NET
```

| Property | Detail |
|---|---|
| **Connection** | HTTPS REST API calls |
| **Supported Providers** | Twilio, Vonage, Africa's Talking, D7 Networks, Infobip, custom HTTP API |
| **Multi-Provider** | Multiple API providers configured simultaneously |
| **Failover** | Auto-switch to backup provider on failure |
| **Cost** | Per-message billing by provider |
| **Internet needed?** | ✅ Yes — requires active internet connection |
| **DLR Support** | ✅ Via provider webhook (inbound HTTP to local listener) |
| **Two-Way SMS** | ✅ Via provider webhook |
| **Throughput** | Highest — limited only by API rate limits |

---

### Method 4 — Modems + SMS API (Hybrid)

```mermaid
flowchart TD
    DISP["SMS Dispatcher"] --> SIMGW["Multi-SIM Gateway Manager\n(Abstraction Layer)"]

    SIMGW --> PRIORITY["Priority & Routing Engine"]

    PRIORITY -->|"Local SIMs first\n(cost optimization)"| GSM_MGR["GSM Modem Manager"]
    PRIORITY -->|"Android phones\n(overflow)"| AND_MGR["Android Phone Manager"]
    PRIORITY -->|"API fallback\n(SIM unavailable)"| API_MGR["SMS API Connector"]

    GSM_MGR --> MODEM["USB Modems"]
    AND_MGR --> PHONE["Android Phones"]
    API_MGR --> TWILIO["Twilio / API Provider"]

    MODEM --> NET["Mobile Network"]
    PHONE --> NET
    TWILIO --> NET

    NET -->|DLR / Reply| DLR_H["DLR & Inbound Handler"]
    DLR_H --> CRM["CRM / Analytics"]
```

| Property | Detail |
|---|---|
| **Strategy** | Use local SIMs first (cheapest), overflow to API |
| **Priority Rules** | Configurable: by cost, by network, by message type |
| **Failover** | Automatic: modem fails → Android → API → next API |
| **Best For** | High-volume campaigns with cost control |
| **Routing Logic** | Per-country, per-operator, per-campaign routing rules |

---

### SMS Method Comparison

| Property | GSM Modem | Android Phone | SMS API | Hybrid |
|---|---|---|---|---|
| **Cost per SMS** | ⭐⭐⭐⭐⭐ Lowest | ⭐⭐⭐⭐ Low | ⭐⭐ Medium-High | ⭐⭐⭐⭐⭐ Optimized |
| **Internet Required** | ❌ No | ❌ No | ✅ Yes | Partial |
| **Setup Complexity** | Medium | Low | Low | Medium |
| **Throughput** | Medium (SIM limits) | Medium | High | High |
| **Two-Way SMS** | ✅ | ✅ | ✅ | ✅ |
| **DLR Reports** | ✅ | ✅ | ✅ | ✅ |
| **Multi-SIM** | ✅ (multi-modem) | ✅ (multi-phone) | ✅ (multi-provider) | ✅ All combined |
| **Hardware Needed** | USB Modem | Android Phone | None | Modem/Phone + API |

---

## Feature Modules

### 1. Customer Relationship Management

| Feature | Description |
|---|---|
| **Customer Database** | Centralized customer profiles with full history |
| **Segmentation** | Tag-based, rule-based, and behavioral segments |
| **Lead Management** | Lead capture, scoring, and pipeline assignment |
| **Sales Pipeline** | Kanban-style deal tracking with stage management |
| **Sales & Revenue Tracking** | Real-time revenue dashboards and forecasting |
| **Communication History** | Full SMS and interaction timeline per customer |
| **Activity Tracking** | Customer event log with timestamps and audit trail |

### 2. Subscription Management

| Feature | Description |
|---|---|
| **Subscription Plans** | Tiered pricing with custom plan builder |
| **Recurring Billing** | Automated billing cycles (daily/weekly/monthly/annual) |
| **Payment Tracking** | Invoice generation, payment status, and reconciliation |
| **Account Management** | Plan changes, renewal history, and customer portal |

### 3. SMS Marketing Campaigns

| Feature | Description |
|---|---|
| **Unlimited Campaigns** | No cap on campaign count or contacts |
| **Bulk SMS Sending** | Millions of messages via queue-based dispatcher |
| **Automatic SMS Sender** | Trigger-based sends without manual intervention |
| **Scheduled SMS** | Date/time + timezone-aware scheduling |
| **Smart SMS Automation** | Conditional flows: if/else, wait, branch logic |
| **Personalized SMS** | Dynamic fields: `{{first_name}}`, `{{plan}}`, `{{amount}}` |
| **SMS Templates** | Reusable, versioned templates with approval workflow |
| **Two-Way SMS** | Inbound message routing to CRM / automation triggers |
| **Delivery Reports** | Real-time DLR processing with status per message |
| **Auto-Retry** | Configurable retry policy for failed messages |
| **Multi-SIM Support** | SIM rotation, provider failover, rate-limit compliance |

### 4. Automated Notifications

| Trigger | Channel |
|---|---|
| Subscription reminder (3d, 1d before expiry) | SMS |
| Payment due / overdue | SMS |
| Subscription renewal confirmation | SMS |
| Booking confirmation | SMS |
| Welcome / onboarding | SMS |

### 5. Analytics & Reporting

| Report | Metrics |
|---|---|
| **Campaign Performance** | Sent, delivered, failed, CTR, opt-out rate |
| **Subscription Analytics** | MRR, ARR, churn rate, LTV, cohort analysis |
| **Sales Analytics** | Win rate, pipeline velocity, revenue by rep |
| **SMS Analytics** | Delivery rate by provider, SIM utilization, latency, cost per message |

---

## System Architecture

### Full Architecture — Desktop EXE

```mermaid
flowchart TD
    subgraph WIN["🖥️ Windows EXE Application"]
        subgraph UI["UI Layer (React)"]
            DASH["Dashboard"]
            CRM_UI["CRM & Leads"]
            CAMP_UI["Campaigns"]
            SMS_UI["SMS Inbox"]
            SUB_UI["Subscriptions"]
            REP_UI["Reports"]
            SET_UI["Settings"]
        end

        subgraph BIZ["Business Logic Layer (Node.js)"]
            AUTH["Auth & RBAC"]
            CRM_SVC["CRM Service"]
            CAMP_SVC["Campaign Service"]
            TMPL_SVC["Template & Personalization"]
            AUTO_SVC["Automation Engine"]
            SUB_SVC["Subscription Service"]
            BILL_SVC["Billing Service"]
            IMEX_SVC["Import / Export Service"]
            SEG_SVC["Segmentation Service"]
        end

        subgraph ASYNC["Async Workers Layer"]
            SCHED["Cron Scheduler"]
            DISP_W["SMS Dispatcher Worker"]
            DLR_W["DLR & Inbound Worker"]
            BILL_W["Billing Scheduler Worker"]
            AUTO_W["Automation Trigger Worker"]
        end

        subgraph DATA["Data Layer"]
            DB["SQLite / PostgreSQL\n(Local)"]
            QUEUE["In-process Job Queue\n(BullMQ)"]
            CACHE["LRU Cache\n(In-memory)"]
            FILES["File Storage\n(Local Disk)"]
        end

        subgraph GWMGR["Multi-SIM Gateway Manager"]
            ROUTER["Routing & Priority Engine"]
            RETRY["Retry & Failover Logic"]
            RATELIM["Rate Limiter per SIM/Provider"]
        end
    end

    subgraph HARDWARE["Hardware / External"]
        MODEMS["GSM Modems\n(USB COM Ports)"]
        PHONES["Android Phones\n(ADB USB/Wi-Fi)"]
        APIPRV["SMS API Providers\n(Twilio / Vonage / etc.)"]
    end

    UI --> BIZ
    BIZ --> ASYNC
    BIZ --> DATA
    ASYNC --> DATA
    ASYNC --> GWMGR
    GWMGR --> MODEMS
    GWMGR --> PHONES
    GWMGR --> APIPRV
    MODEMS -->|DLR / Inbound| GWMGR
    PHONES -->|DLR / Inbound| GWMGR
    APIPRV -->|DLR / Webhook| GWMGR
    GWMGR --> DLR_W
```

---

## Core Architecture Flows

### Flow 1: SMS Campaign Send (Desktop)

```mermaid
sequenceDiagram
    participant User as User (Desktop UI)
    participant CAMP as Campaign Service
    participant TMPL as Template/Personalization
    participant QUEUE as Job Queue
    participant DISP as SMS Dispatcher Worker
    participant GWM as Multi-SIM Gateway Manager
    participant HW as Modem / Android / API

    User->>CAMP: Create & launch campaign
    CAMP->>TMPL: Render personalized messages (batch)
    TMPL-->>CAMP: Rendered message payloads
    CAMP->>QUEUE: Enqueue message batch (idempotency key)
    QUEUE-->>DISP: Dequeue messages (background worker)
    DISP->>GWM: Route via optimal SIM / provider
    GWM->>HW: Transmit SMS
    HW-->>GWM: DLR (delivered / failed)
    GWM-->>DISP: Update delivery status
    DISP-->>QUEUE: ACK / schedule retry on failure
    DISP->>DB: Write delivery event
```

---

### Flow 2: Automated Subscription Reminder

```mermaid
sequenceDiagram
    participant SCHED as Cron Scheduler
    participant SUB as Subscription Service
    participant AUTO as Automation Engine
    participant TMPL as Template Service
    participant QUEUE as Job Queue
    participant DISP as SMS Dispatcher Worker
    participant HW as SMS Gateway

    SCHED->>SUB: Poll expiring subscriptions (T-3d, T-1d, T-0)
    SUB-->>SCHED: List of qualifying customers
    SCHED->>AUTO: Trigger rule: "subscription_reminder"
    AUTO->>TMPL: Fetch & personalize reminder template
    TMPL-->>AUTO: Rendered SMS content
    AUTO->>QUEUE: Enqueue reminder messages
    QUEUE-->>DISP: Dequeue & dispatch
    DISP->>HW: Send reminder SMS
    HW-->>DISP: Delivery confirmation
    DISP->>DB: Log communication event
```

---

### Flow 3: Two-Way SMS / Delivery Report (Desktop)

```mermaid
sequenceDiagram
    participant CUST as Customer (Phone)
    participant HW as Modem / Android / API
    participant GWM as Multi-SIM Gateway Manager
    participant DLR_W as DLR & Inbound Worker
    participant CRM as CRM Service
    participant AUTO as Automation Engine

    CUST->>HW: Reply "STOP" or any inbound message
    HW->>GWM: AT unsolicited / APK callback / API webhook
    GWM->>DLR_W: Classify: DLR or inbound reply
    alt Delivery Report (DLR)
        DLR_W->>DB: Update message status
        DLR_W->>Analytics: Update delivery stats
    else Inbound Reply
        DLR_W->>CRM: Store reply in conversation thread
        DLR_W->>AUTO: Evaluate automation triggers (opt-out, keyword)
    end
```

---

### Flow 4: Contact Import / Export

```mermaid
sequenceDiagram
    participant User as User (Desktop UI)
    participant IMEX as Import/Export Service
    participant FILES as Local File Storage
    participant DB as Local Database
    participant SEG as Segmentation Service

    User->>IMEX: Select CSV / Excel file
    IMEX->>FILES: Copy raw file to app data folder
    IMEX->>IMEX: Parse, validate, deduplicate rows
    IMEX->>DB: Upsert contact records (batch)
    IMEX->>SEG: Re-evaluate segments for new contacts
    SEG-->>IMEX: Segment assignments updated
    IMEX-->>User: Import report (success / failure rows)
```

---

## Data Architecture

### Database Schema (Core Tables)

```mermaid
erDiagram
    ACCOUNTS {
        uuid id PK
        string name
        string plan_tier
        timestamp created_at
    }
    USERS {
        uuid id PK
        uuid account_id FK
        string email
        string role
        string password_hash
        timestamp last_login
    }
    CUSTOMERS {
        uuid id PK
        uuid account_id FK
        string phone
        string first_name
        string last_name
        string email
        text custom_fields
        timestamp created_at
    }
    SEGMENTS {
        uuid id PK
        uuid account_id FK
        string name
        text rules
    }
    SUBSCRIPTIONS {
        uuid id PK
        uuid customer_id FK
        uuid plan_id FK
        string status
        date next_billing_date
        timestamp created_at
    }
    SUBSCRIPTION_PLANS {
        uuid id PK
        uuid account_id FK
        string name
        decimal price
        string billing_cycle
        text features
    }
    CAMPAIGNS {
        uuid id PK
        uuid account_id FK
        string name
        string status
        timestamp scheduled_at
        uuid template_id FK
        uuid segment_id FK
        string sms_method
    }
    SMS_MESSAGES {
        uuid id PK
        uuid campaign_id FK
        uuid customer_id FK
        string phone_to
        string content
        string status
        string method
        string provider_or_sim
        int retry_count
        timestamp sent_at
        timestamp delivered_at
    }
    TEMPLATES {
        uuid id PK
        uuid account_id FK
        string name
        string body
        string category
        int version
    }
    BILLING_RECORDS {
        uuid id PK
        uuid subscription_id FK
        decimal amount
        string status
        timestamp due_date
        timestamp paid_at
    }
    SMS_GATEWAYS {
        uuid id PK
        string type
        string name
        string com_port_or_host
        string api_key
        boolean is_active
        int priority
    }

    ACCOUNTS ||--o{ USERS : has
    ACCOUNTS ||--o{ CUSTOMERS : manages
    ACCOUNTS ||--o{ CAMPAIGNS : owns
    ACCOUNTS ||--o{ SMS_GATEWAYS : configures
    CUSTOMERS ||--o{ SUBSCRIPTIONS : has
    SUBSCRIPTIONS }o--|| SUBSCRIPTION_PLANS : follows
    SUBSCRIPTIONS ||--o{ BILLING_RECORDS : generates
    CAMPAIGNS }o--|| TEMPLATES : uses
    CAMPAIGNS }o--|| SEGMENTS : targets
    CAMPAIGNS ||--o{ SMS_MESSAGES : produces
    CUSTOMERS ||--o{ SMS_MESSAGES : receives
```

---

### Local Cache Patterns (In-memory LRU)

| Key Pattern | Purpose | TTL |
|---|---|---|
| `idempotency:{campaign_id}:{msg_id}` | Prevent duplicate sends | 24h |
| `rate_limit:{gateway_id}:{window}` | Per-SIM / per-provider rate limiting | 1min |
| `segment_cache:{segment_id}` | Cached segment member list | 15min |
| `lock:campaign:{campaign_id}` | Exclusive dispatch lock | 5min |
| `dlr_pending:{message_id}` | Track awaiting DLR messages | 48h |
| `gateway_health:{gateway_id}` | Health status of each SMS gateway | 30s |

---

## Application Layers

### Desktop App Process Architecture

```mermaid
flowchart LR
    subgraph ELECTRON["Electron Shell"]
        RENDER["Renderer Process\n(React UI)\nOne per window"]
        MAIN["Main Process\n(Node.js)\nSingle instance"]
        PRELOAD["Preload Script\nSecure IPC bridge"]
    end

    subgraph WORKERS["Background Threads"]
        W1["SMS Dispatcher Thread"]
        W2["Automation Engine Thread"]
        W3["Billing Scheduler Thread"]
        W4["DLR Listener Thread"]
    end

    RENDER <-->|IPC (contextBridge)| PRELOAD
    PRELOAD <-->|ipcMain / ipcRenderer| MAIN
    MAIN --> WORKERS
    MAIN --> DB["SQLite / PostgreSQL"]
    WORKERS --> DB
```

### Module Responsibilities

| Module | Responsibility |
|---|---|
| **Renderer (UI)** | All user-facing screens — React components, charts, forms |
| **Main Process** | App lifecycle, DB access, file system, gateway config |
| **Preload Script** | Secure IPC bridge — exposes only allowed APIs to renderer |
| **Dispatcher Worker** | Reads queue, routes messages to Multi-SIM Gateway Manager |
| **DLR Listener** | Monitors serial ports, ADB, and local HTTP webhook server for inbound |
| **Automation Worker** | Evaluates triggers, executes flow steps, enqueues messages |
| **Billing Scheduler** | Runs cron jobs for subscription checks and payment reminders |

---

## Technology Stack

> [!NOTE]
> Stack chosen to produce a single Windows EXE with no external server dependencies for core features.

### Core Technologies

| Layer | Technology | Why |
|---|---|---|
| **Desktop Shell** | Electron.js (v30+) | Packages Node.js + Chromium into native Windows EXE |
| **UI Framework** | React 18 + Vite | Fast, component-based, rich ecosystem |
| **UI Components** | Ant Design or shadcn/ui | Professional desktop-grade component library |
| **Charts** | Recharts or Apache ECharts | Analytics dashboards |
| **Backend Logic** | Node.js (inside Electron Main) | Unified JS stack, full access to OS APIs |
| **Local Database** | SQLite (via better-sqlite3) | Embedded, zero-config, file-based |
| **Multi-user DB** | PostgreSQL (bundled portable) | Optional for teams sharing one machine |
| **Job Queue** | BullMQ + Redis (embedded) | Reliable async dispatch with retry |
| **In-memory Cache** | LRU-Cache | Fast segment/session lookups |
| **GSM Modem** | serialport (Node.js library) | AT command communication over COM ports |
| **Android/ADB** | @devicefarmer/adbkit | ADB bridge for Android SMS gateway |
| **SMS APIs** | Twilio SDK, Vonage SDK, Axios (generic HTTP) | Cloud SMS provider integration |
| **File Processing** | xlsx (SheetJS) + csv-parse | Excel and CSV import/export |
| **Scheduling** | node-cron | Background cron jobs inside Electron |
| **Local HTTP** | Express.js (embedded) | Webhook receiver for API provider DLR callbacks |
| **Packaging** | electron-builder | Produces `.exe` NSIS installer for Windows |
| **Auto-Update** | electron-updater | Silent background updates from update server |
| **Logging** | electron-log | File-based log rotation, Windows Event log |

### Hardware Integration

| Hardware | Windows Driver | Communication Method |
|---|---|---|
| **Huawei E3372 USB Modem** | Built-in Windows CDC driver | Serial port (COM) + AT commands |
| **Sierra Wireless Modem** | Built-in Windows driver | Serial port (COM) + AT commands |
| **Any USB GSM Modem** | Windows CDC ACM | Serial port (COM) + AT commands |
| **Android Phone (USB)** | Google ADB driver | ADB shell commands via adbkit |
| **Android Phone (Wi-Fi)** | None (network) | ADB TCP/IP via LAN |

---

## Security & Compliance

### RBAC Model

```mermaid
flowchart LR
    SA["Super Admin\n(Platform Owner)"] --> AA
    AA["Account Admin\n(Business Owner)"] --> MG
    AA --> OP
    MG["Manager\n(Campaign/Sales Lead)"] --> AG
    OP["Operator\n(Support Staff)"] --> AG
    AG["Agent\n(Read + Limited Send)"]

    SA -.->|All accounts| ALL["All Resources"]
    AA -.->|Own account| OWN["Account Resources"]
    MG -.->|Campaigns, Contacts| CAMP_RES["Campaign Resources"]
    OP -.->|Contacts, Comms| CONT_RES["Contact Resources"]
    AG -.->|Read, Reply| READ_RES["Read Resources"]
```

### Security Checklist

- [x] **Local Auth** — username + password, bcrypt hashed, stored in local DB
- [x] **Session Tokens** — in-memory JWT or encrypted local token
- [x] **RBAC enforcement** — role check on every IPC handler in Main process
- [x] **API Key Encryption** — Twilio/Vonage keys encrypted at rest using OS keychain (Windows Credential Manager)
- [x] **Phone Number Protection** — opt-out blacklist respected before every dispatch
- [x] **Audit Log** — all write operations recorded with actor + timestamp in local DB
- [x] **GDPR/opt-out** — global STOP list checked before every message send
- [x] **Data Backup** — local DB backup to user-defined folder (manual or scheduled)
- [x] **TLS** — all SMS API calls use HTTPS/TLS 1.2+

---

## MVP Roadmap

```mermaid
flowchart LR
    subgraph P0["Phase 0 — Foundation (Weeks 1–4)"]
        F0A["Electron App Shell\n+ React UI skeleton"]
        F0B["Auth / RBAC / Local DB\n(SQLite)"]
        F0C["Customer DB\n+ Import CSV/Excel"]
        F0D["Settings screen\nGateway configuration"]
    end

    subgraph P1["Phase 1 — SMS Core (Weeks 5–8)"]
        F1A["Campaign Builder\n+ Templates"]
        F1B["Bulk SMS Dispatcher\n+ Job Queue"]
        F1C["GSM Modem Driver\n(AT commands / COM port)"]
        F1D["Android ADB Driver"]
        F1E["SMS API Connector\n(Twilio / Vonage)"]
        F1F["DLR + Delivery Reports"]
    end

    subgraph P2["Phase 2 — Automation (Weeks 9–12)"]
        F2A["Subscription + Billing\nModule"]
        F2B["Automation Engine\n(triggers / flows)"]
        F2C["Scheduled SMS\n+ Reminders"]
        F2D["Two-Way SMS\nInbox UI"]
        F2E["Multi-SIM Routing\n+ Failover"]
    end

    subgraph P3["Phase 3 — Intelligence (Weeks 13–16)"]
        F3A["Analytics Dashboard\n(Charts + KPIs)"]
        F3B["Segmentation Engine"]
        F3C["Campaign Performance\nReports"]
        F3D["EXE Installer + Auto-Updater\n(electron-builder)"]
    end

    P0 --> P1 --> P2 --> P3
```

| Phase | Deliverable | Timeline |
|---|---|---|
| **0** | Electron shell, Auth, CRM, SQLite, Settings | Weeks 1–4 |
| **1** | Bulk SMS, all 3 gateway drivers, DLR, Templates | Weeks 5–8 |
| **2** | Subscriptions, Billing, Automation, Two-Way SMS, Routing | Weeks 9–12 |
| **3** | Analytics, Segmentation, Windows EXE installer + updater | Weeks 13–16 |

---

> [!IMPORTANT]
> **No code will be written until architecture is fully approved.**
> This document is the design contract. Review and confirm before implementation begins.

> [!TIP]
> **Start with the Multi-SIM Gateway Manager** as the first module to design in detail — it is the core abstraction that all 4 SMS methods plug into, and the hardest to refactor later.

> [!NOTE]
> **SQLite is sufficient for single-machine use.** If multiple users on the same LAN need to share data, switch to a bundled portable PostgreSQL instance. This decision can be made per-installation without changing application code — only the DB adapter changes.
