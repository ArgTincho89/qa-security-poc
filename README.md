# qa-security-poc

A deliberately vulnerable **QA Tracker** (mini bug/ticket tracker) built with Node.js + TypeScript + Express, used as a hands-on lab for five tools: **Herdr** (agent/workspace orchestration), **CodeQL** (SAST), **Dependabot** (dependency risk), **Sentry** (error monitoring), and **SigNoz** (distributed tracing, self-hosted Community).

> **VULNERABLE BY DESIGN - DO NOT DEPLOY.** Local training only. It contains intentional SQL injection and command injection flaws, pins an outdated `lodash@4.17.15`, and uses fake credentials. Never expose it to a public network or use real data.

## Start here

| Doc | Purpose |
| --- | --- |
| [docs/EXPERIMENTS.md](docs/EXPERIMENTS.md) | Guided lab: exact payloads, expected results, which tool to watch. **Start here to play.** |
| [docs/HERDR.md](docs/HERDR.md) | Herdr exercises: persistent tabs, background helper agents, OSC 7501 status, customization. |
| [docs/RUNBOOK.md](docs/RUNBOOK.md) | Machine state, installation from scratch, troubleshooting, observation URLs. |

## The design: injectable vs safe fields

The web UI at <http://localhost:3000> labels each field. Type the same payload into both and compare:

| Field / endpoint | State | What it demonstrates |
| --- | --- | --- |
| Login **username** (`POST /api/login`) | VULNERABLE (concatenated) | Auth bypass: `' OR '1'='1' OR '1'='1` |
| Login **password** (`POST /api/login`) | SAFE (`$1`) | Same payload does nothing |
| Ticket **search** (`GET /api/tickets?search=`) | VULNERABLE | Dump all rows; `UNION SELECT` extracts fake users |
| Ticket **status** (`GET /api/tickets?status=`) | SAFE (`$1`) | Injection payload returns 0 rows |
| `GET /api/tickets-safe?search=` | SAFE | Same payload treated as a literal |
| New ticket / comment forms | SAFE | Parameterized INSERTs |
| `GET /ping?host=` | VULNERABLE | Command injection (`child_process.exec`) |
| `GET /boom`, `GET /api/tickets/abc` | error demos | Sentry issues with stack traces |
| `GET /api/reports/slow` | slow demo | `pg_sleep(2)` span in SigNoz |

The database is a dedicated `qatracker` database on the local PostgreSQL 18.3 (localhost:5432), seeded by `npm run seed`. CodeQL flags only the vulnerable handlers - that contrast is the point.

## Run locally

```powershell
# already installed on the prepared machine; otherwise: npm install
npm run seed          # create/seed users, tickets, comments (idempotent)
npm run dev           # http://localhost:3000
# second terminal:
npm run smoke         # exercises vulnerable + safe endpoints
```

Build/run compiled version with `npm run build ; npm start`. Set `DATABASE_URL`, `SENTRY_DSN`, `NODE_ENV` and `OTEL_EXPORTER_OTLP_ENDPOINT` in `.env` (copy `.env.example`). If `SENTRY_DSN` is empty, Sentry is skipped and the app still runs.

## What each tool catches

| Tool | Signal in this repo | Where to observe |
| --- | --- | --- |
| Herdr | Persistent tabs, background helpers, agent status | Your Herdr space; see [HERDR.md](docs/HERDR.md) |
| CodeQL | 6 alerts: `js/sql-injection` at the two vulnerable handlers (`/api/login`, `/api/tickets`), `js/command-line-injection` (`/ping`), 3x `js/missing-rate-limiting` (bonus) | <https://github.com/ArgTincho89/qa-security-poc/security/code-scanning> |
| Dependabot | Alert for `lodash@4.17.15` + 6 upgrade PRs | <https://github.com/ArgTincho89/qa-security-poc/security/dependabot> and `/pulls` |
| Sentry | `QA-SECURITY-POC-1` "Demo error for Sentry" and errors caused by injected payloads | <https://mmiles.sentry.io/issues/> |
| SigNoz | Express request spans, `pg.query:SELECT qatracker` from `/api/tickets`, slow span from `/api/reports/slow` | <http://localhost:8080> (admin@poc.local / SignozPoc#2026) |

OpenTelemetry auto-instruments Express, `pg`, and `child_process`, exporting OTLP/HTTP to `http://localhost:4318/v1/traces`. Sentry is initialized in `src/sentry.ts` (only when a DSN is present) and wired through `Sentry.setupExpressErrorHandler(app)`.

## Learning checklist

1. Type `' OR '1'='1` in the vulnerable search box -> 8 tickets; in the safe search box -> 0.
2. Paste the UNION payload from [EXPERIMENTS.md](docs/EXPERIMENTS.md#2-sql-injection---data-exfiltration-via-union-search-field) -> fake credentials appear as ticket rows.
3. Open Code scanning and follow the data-flow path from `req.query` to the SQL sink; confirm the safe routes are not flagged.
4. Trigger `/boom` and `/api/tickets/abc`; find both issues in Sentry with readable stacks.
5. Trigger `/api/reports/slow`; find the long span in SigNoz Traces.
6. Review (do not merge) the Dependabot lodash PR.
7. Run the whole lab from named Herdr tabs and delegate one check to a background helper with `hc run --bg`.
