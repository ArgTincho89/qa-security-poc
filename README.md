# qa-security-poc

A deliberately vulnerable Node.js + TypeScript + Express application for learning how four developer-security tools behave in practice: GitHub CodeQL, Dependabot, Sentry, and OpenTelemetry with SigNoz.

> **VULNERABLE BY DESIGN — DO NOT DEPLOY.** This is local-only training material. It contains intentional SQL injection and command injection flaws, and it pins an outdated version of Lodash. Never expose it to a public network or use it with real data or credentials.

## Setup & testing

Follow [docs/RUNBOOK.md](docs/RUNBOOK.md) for the full setup, the two manual steps (WSL 2/Docker Engine and Sentry DSN), and where to observe results. Once the app is running, `npm run smoke` exercises all four endpoints. The SigNoz installation descriptor is `infra/signoz/casting.yaml`.

## What this POC teaches

| Endpoint | Vulnerability | Which tool catches it |
| --- | --- | --- |
| `GET /search?q=` | SQL injection via string-concatenated query | CodeQL (`js/sql-injection`) |
| `GET /ping?host=` | Command injection via `child_process.exec` | CodeQL (`js/command-line-injection`) |
| `GET /boom` | Unhandled exception / error monitoring | Sentry |
| All requests | Distributed traces and spans | OpenTelemetry + SigNoz |
| `lodash@4.17.15` | Known vulnerable dependency (prototype pollution CVEs) | Dependabot |

### CodeQL — SAST

CodeQL statically analyzes source code for dangerous data flows. It flags the concatenation of request input into the SQL string in `/search` and into the shell command in `/ping`. The workflow in `.github/workflows/codeql.yml` uploads results to GitHub Security → Code scanning alerts.

### Dependabot — supply-chain / dependency risk

Dependabot monitors `package.json` and opened pull requests for dependency updates. The exact pin `lodash: 4.17.15` is intentionally old so Dependabot raises an alert and proposes an upgrade. In QA terms: this is how you catch known vulnerable transitive or direct dependencies before they ship.

### Sentry — error monitoring

Sentry captures unhandled exceptions, groups them, and records stack traces and request context. Hitting `/boom` produces an event in Sentry when `SENTRY_DSN` is configured. The Express error handler is registered after all routes so thrown errors are reported before the generic 500 response.

### OpenTelemetry + SigNoz — observability / tracing

The Node SDK auto-instruments Express, `pg`, and `child_process`, exporting spans via OTLP/HTTP. SigNoz receives those spans and shows request traces, latency, and error spans. This is the runtime counterpart to static analysis: you see what actually happened, not just what could happen.

## Run locally

```bash
npm install
cp .env.example .env
npm run dev
```

The app listens on `http://localhost:3000` by default. Verify it is up:

```bash
curl http://localhost:3000/health
```

Build and run the compiled version:

```bash
npm run build
npm start
```

To make the `/search` route return rows, point `DATABASE_URL` at a local PostgreSQL instance with a `users` table. Without a database it still demonstrates the flaw: the 500 response includes the concatenated SQL string.

## Trigger each finding

```bash
# SQL injection: the injected expression appears in the returned SQL string.
curl "http://localhost:3000/search?q=' OR '1'='1"

# Command injection: the appended command output appears in the response.
# Use a harmless payload on your own machine, e.g.:
curl "http://localhost:3000/ping?host=127.0.0.1"

# Sentry: throws an unhandled error (500 JSON response).
curl "http://localhost:3000/boom"
```

## Configure Sentry

Set `SENTRY_DSN` in `.env` (or in the environment) before starting the app:

```dotenv
SENTRY_DSN=https://<key>@<org>.ingest.sentry.io/<project>
NODE_ENV=development
```

If `SENTRY_DSN` is empty or absent, Sentry is skipped and startup continues normally. `NODE_ENV` becomes the Sentry environment name.

## Point OpenTelemetry at SigNoz

SigNoz accepts OTLP traces over HTTP on port `4318`. Set the collector endpoint in `.env`:

```dotenv
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318
```

The exporter appends `/v1/traces`, so traces are sent to `http://localhost:4318/v1/traces`. Start SigNoz locally (for example with its official Docker Compose setup), generate traffic to `/health`, `/search`, `/ping`, and `/boom`, then inspect the traces in the SigNoz UI.

## Learning checklist

| Tool | What to observe |
| --- | --- |
| CodeQL | Run the workflow, open Code scanning alerts, read the data-flow path from `req.query` to the sink for both `/search` and `/ping`. Confirm `injections/unsafe` queries explain the source → sink chain. |
| Dependabot | Check the Dependabot alert for `lodash@4.17.15`, inspect the advisory, then review the generated upgrade PR (do not merge it for this POC — the vulnerable pin is intentional). |
| Sentry | Confirm the `/boom` event appears with the exact message `Demo error for Sentry`, a stack trace, and the `development` environment. Compare it with the 500 response returned to the client. |
| OpenTelemetry + SigNoz | Find spans for Express requests, the `pg` query from `/search`, and the `child_process.exec` call from `/ping`. Note the error span created by `/boom` and how trace IDs correlate with Sentry events. |
| QA practice | Write a regression test asserting the vulnerable behavior, then verify a proposed fix makes CodeQL, the runtime traces, and the test agree. This is how static findings become actionable quality gates. |
