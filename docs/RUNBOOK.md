# qa-security-poc Runbook

Operational guide for the deliberately vulnerable `qa-security-poc` and for observing findings in CodeQL, Dependabot, Sentry, and SigNoz.

> **VULNERABLE BY DESIGN - DO NOT DEPLOY.** This app contains intentional SQL injection and command injection flaws and pins a vulnerable dependency (`lodash@4.17.15`). Run it locally only, never with real data or credentials.

This POC is a learning vehicle for a QA engineer: each tool demonstrates one quality/security signal (SAST, supply-chain risk, error monitoring, distributed tracing).

## Current machine state (verified)

Everything below is already installed and was verified end-to-end on this Windows machine (non-admin shell):

| Component | State | Notes |
| --- | --- | --- |
| WSL distro `signoz-ubuntu` (Ubuntu 24.04) | Running | Imported WITHOUT admin via `wsl --import`; default user root; systemd enabled (`/etc/wsl.conf`). |
| Docker Engine 29.10.1 | Running inside WSL | Native engine via `get.docker.com`, managed by systemd. NOT Docker Desktop. |
| Foundry `foundryctl` v0.5.0 | Installed | `/root/.local/bin/foundryctl`; stack cast from `/root/casting.yaml` (same content as `infra/signoz/casting.yaml`). |
| SigNoz v0.153.0 | Running | UI `http://localhost:8080`, OTLP gRPC `4317`, OTLP HTTP `4318`. |
| Mirrored WSL networking | Configured | `C:\Users\marti\.wslconfig` -> `[wsl2] networkingMode=mirrored`. Required for Windows -> WSL localhost access. |
| Keepalive scheduled task | Running | `SigNoz-WSL-Keepalive` (AtLogOn) holds the distro open; without it the imported distro stops when idle. |
| SigNoz first-run admin | Created | `admin@poc.local` / `SignozPoc#2026` (local-only throwaway POC credentials, intentionally documented). |
| Sentry project + DSN | Configured | Org `mmiles`, project `qa-security-poc` (platform `node-express`). DSN in local `.env` (gitignored). Verified issue: `QA-SECURITY-POC-1`. |
| CodeQL | 4 alerts | `js/sql-injection` (/search), `js/command-line-injection` (/ping), 2x `js/missing-rate-limiting` (bonus, not seeded). |
| Dependabot | 6 PRs open | Alerts + automated security fixes enabled. Includes `lodash 4.17.15 -> 4.18.1`. |

## Quick start (everything is already installed)

From the repo root on Windows:

```powershell
# 1. Verify/repair SigNoz reachability (idempotent, no admin):
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/signoz-up.ps1

# 2. Run the app:
npm install
npm run dev          # or: npm run build ; npm start

# 3. Fire the demo endpoints:
npm run smoke
```

Expected smoke results:

| Endpoint | Status | Why |
| --- | --- | --- |
| `GET /health` | 200 | Liveness check. |
| `GET /search?q=' OR '1'='1` | 500 | SQL injection executes; DB has no `users` table. The concatenated SQL is still returned in the error body. |
| `GET /ping?host=127.0.0.1` | 200 | Command injection via `child_process.exec`; ping output returned. |
| `GET /boom` | 500 | Throws `Demo error for Sentry`; captured by Sentry. |

## Where to observe results

| Tool | URL |
| --- | --- |
| GitHub Actions | <https://github.com/ArgTincho89/qa-security-poc/actions> |
| Code scanning (CodeQL) | <https://github.com/ArgTincho89/qa-security-poc/security/code-scanning> |
| Dependabot alerts | <https://github.com/ArgTincho89/qa-security-poc/security/dependabot> |
| Pull requests (Dependabot) | <https://github.com/ArgTincho89/qa-security-poc/pulls> |
| Sentry issues | <https://mmiles.sentry.io/issues/> (project `qa-security-poc`) |
| Verified Sentry issue | <https://mmiles.sentry.io/issues/165289836/> (`QA-SECURITY-POC-1`, "Error: Demo error for Sentry") |
| SigNoz UI | <http://localhost:8080> (login `admin@poc.local` / `SignozPoc#2026`) |

In SigNoz: open **Traces**, filter service `qa-security-poc`. You should see spans for the Express requests, including `pg.query:SELECT` / `pg.connect` from `/search` and the `/boom` request. Traces are stored in ClickHouse table `signoz_traces.signoz_index_v3` (new schema; the old `signoz_spans` table stays empty).

## Sentry details

Setup was completed through the official **Sentry CLI agent handoff** (user-approved):

- CLI v0.51.0 at `C:\Users\marti\bin\sentry.exe` (on user PATH), authenticated to org `mmiles` on `sentry.io`.
- Project `qa-security-poc` created with platform `node-express`, team `mmiles`.
- DSN written to local `.env` (gitignored) together with `NODE_ENV=development`.
- The SDK (`@sentry/node` v10) was already in the code: `src/sentry.ts` initializes only when `SENTRY_DSN` is set, and `Sentry.setupExpressErrorHandler(app)` captures route errors.
- Verified: `GET /boom` produced issue `QA-SECURITY-POC-1` with a readable stack trace (source context lines included) and environment `development`.

Useful read-only commands:

```powershell
sentry auth status
sentry issue list mmiles/qa-security-poc --query "Demo error for Sentry" --period 1h
sentry issue view QA-SECURITY-POC-1
```

`.env` keys (values masked):

```dotenv
PORT=3000
SENTRY_DSN=https://<key>@<org>.ingest.de.sentry.io/<project>
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318
DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres
NODE_ENV=development
```

If `SENTRY_DSN` is empty, Sentry initialization is skipped and the app still runs.

Manual alternative (other machines): create a free Developer-plan account at <https://sentry.io>, create a Node.js project, copy its DSN into `.env`.

## SigNoz details

- UI login: `admin@poc.local` / `SignozPoc#2026` (local throwaway admin, org `qa-poc`).
- The app exports OTLP HTTP to `http://localhost:4318/v1/traces` by default (`src/tracing.ts`, service name `qa-security-poc`).
- Stack management inside WSL:

```powershell
wsl -d signoz-ubuntu -u root -- docker ps
wsl -d signoz-ubuntu -u root -- bash -lc "export PATH=/root/.local/bin:`$PATH; foundryctl --help"
```

- The casting spec lives at `infra/signoz/casting.yaml` (compose flavor, docker mode). Legacy `install.sh` / `deploy/` compose is deprecated since SigNoz v0.130.0; Foundry is the supported installer. Reference: <https://signoz.io/docs/install/docker/>.

## Reproduce from scratch on another Windows machine

### Path A - no admin (the path actually used here)

1. Download the official Ubuntu 24.04 WSL rootfs (use `curl.exe`, not `Invoke-WebRequest`, in non-interactive shells):

```powershell
curl.exe -fL -o "$env:TEMP\ubuntu-wsl-rootfs.tar.gz" https://cloud-images.ubuntu.com/wsl/releases/noble/current/ubuntu-noble-wsl-amd64-wsl.rootfs.tar.gz
```

2. Import it as a distro (no elevation needed):

```powershell
wsl --import signoz-ubuntu "$env:LOCALAPPDATA\wsl\signoz-ubuntu" "$env:TEMP\ubuntu-wsl-rootfs.tar.gz" --version 2
```

3. Inside the distro (root), ensure `/etc/wsl.conf` contains `[boot]` / `systemd=true`, then install Docker Engine natively (NOT Docker Desktop - ClickHouse Keeper segfaults with exit 139 under Docker Desktop on Windows):

```bash
curl -fsSL https://get.docker.com | sh
systemctl enable --now docker
docker ps
```

4. Install Foundry and cast the stack (use `infra/signoz/casting.yaml` from this repo):

```bash
curl -fsSL https://signoz.io/foundry.sh | bash
export PATH=/root/.local/bin:$PATH
foundryctl cast -f /root/casting.yaml
```

5. On Windows, create `C:\Users\<you>\.wslconfig`:

```ini
[wsl2]
networkingMode=mirrored
```

Then run `wsl --shutdown` once. Mirrored mode is REQUIRED: under default NAT mode the Windows Hyper-V firewall blocks Windows -> WSL TCP (ping works, ports do not). Note: WSL 2.6.3 rejects `hostAddressLoopback` as an unknown key - do not add it.

6. Keep the distro alive (imported distros stop ~8s after the last session ends, even with systemd). Run `scripts/signoz-up.ps1`, which creates the `SigNoz-WSL-Keepalive` logon task and an immediate keepalive process.

7. Complete SigNoz first-run setup (REQUIRED, or the collector never gets its pipeline config - see Troubleshooting):

```powershell
curl.exe -s -X POST http://localhost:8080/api/v1/register -H "Content-Type: application/json" -d '{"name":"Admin","email":"admin@poc.local","password":"<12+ chars, upper+lower+digit+symbol>","orgName":"qa-poc"}'
```

8. Point the app at SigNoz (default `.env` already does) and run the Quick start.

### Path B - classic admin path

`wsl --install -d Ubuntu` from an admin PowerShell (may require reboot; create a UNIX user), then the same Docker/Foundry/networking/keepalive/registration steps.

### PowerShell + WSL gotchas

- `wsl.exe` mangles nested quotes. Put bash scripts in a file and run `wsl -d signoz-ubuntu -u root -- bash /mnt/c/<path>/script.sh` instead of long inline `bash -c "..."`.
- Use `curl.exe` for downloads; `Invoke-WebRequest` can fail in non-interactive shells.
- `wsl -l -v` prints UTF-16 (characters spaced out); set `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8` or strip nulls when parsing.
- `foundryctl` installs to `/root/.local/bin` (not on PATH by default).

## Troubleshooting

| Symptom | Cause / Fix |
| --- | --- |
| Windows cannot reach `localhost:8080` / `:4318` (ping to WSL IP works, TCP fails) | Default NAT mode + Hyper-V firewall. Set `networkingMode=mirrored` in `.wslconfig`, then `wsl --shutdown` once. |
| SigNoz works, then dies seconds later; `wsl -l -v` shows Stopped | Imported distro idles out without a keepalive. Run `scripts/signoz-up.ps1`; check task `SigNoz-WSL-Keepalive`. |
| No traces in SigNoz; ingester logs `cannot create agent without orgId`; OTLP POST gets ECONNRESET | First-run setup incomplete (`setupCompleted=false`): the OpAMP server refuses the collector until an org exists, so it runs with no receivers/exporters. POST `/api/v1/register` (step 7 above); the collector picks up its config within ~30s. |
| `wsl: unknown key 'wsl2.hostAddressLoopback'` | Remove that key from `.wslconfig` (unsupported in WSL 2.6.3). |
| `Cannot connect to the Docker daemon` inside WSL | `systemctl start docker` (or `service docker start`). |
| Containers restart-loop / OOM | Give WSL more memory: `memory=6GB` under `[wsl2]` in `.wslconfig` (minimum 4 GB), then `wsl --shutdown`. |
| ClickHouse Keeper exit code 139 / segfault | You are on Docker Desktop virtualization. Use native Docker Engine inside WSL 2. See <https://signoz.io/docs/install/docker/>. |
| `foundryctl cast` fails | Re-run with `--debug`. |
| Smoke script shows `[ERR]` for all endpoints | App not running or wrong `BASE_URL`. Start with `npm run dev`. |
| `/search` returns 500 | Expected: no `users` table. The concatenated SQL string is still demonstrated. |
| App logs `SENTRY_DSN not set, skipping` | `.env` missing/empty `SENTRY_DSN`. |

## Expected observations checklist

| Tool | Expected observation | Where to confirm |
| --- | --- | --- |
| CodeQL | 4 alerts: `js/sql-injection` (/search), `js/command-line-injection` (/ping), 2x `js/missing-rate-limiting` (bonus) | Code scanning alerts |
| Dependabot | Alert on `lodash@4.17.15` + 6 upgrade PRs (lodash, actions/checkout, @types/node, typescript, 2x OTel) | Dependabot alerts + Pull requests |
| Sentry | Issue `QA-SECURITY-POC-1`: "Error: Demo error for Sentry", readable stack with source context, environment `development` | <https://mmiles.sentry.io/issues/165289836/> |
| SigNoz | Spans for service `qa-security-poc`: Express request spans, `pg.query:SELECT` + `pg.connect` from `/search`, `/ping` and `/boom` requests | SigNoz Traces UI at <http://localhost:8080> |
