# qa-security-poc Runbook

Operational guide for running the deliberately vulnerable `qa-security-poc` and observing findings in CodeQL, Dependabot, Sentry, and SigNoz.

> **VULNERABLE BY DESIGN — DO NOT DEPLOY.** This app contains intentional SQL injection and command injection flaws and pins a vulnerable dependency. Run it locally only.

## What is automated vs manual

| Area | Status | What you do |
| --- | --- | --- |
| Application code, CodeQL workflow, Dependabot config, smoke script | Automated in repo | Pull/run the code; GitHub runs workflows after push. |
| WSL 2 + Ubuntu + Docker Engine | Manual (Windows admin/reboot) | Install a WSL distro and Docker Engine inside it. Requires admin PowerShell and may require a reboot. |
| Sentry project/DSN | Manual (your account) | Create your own Sentry project and put its DSN in `.env`. |
| SigNoz deploy | Manual local deploy | Install Foundry and `cast` the included `infra/signoz/casting.yaml`. |

## Prerequisites / current machine state

This machine currently has **WSL 2 enabled but NO Linux distro installed**. Before SigNoz can run, install Ubuntu in WSL and Docker Engine inside that distro.

## 1) Install Ubuntu on Windows (admin PowerShell)

Open **PowerShell as Administrator** on Windows:

```powershell
wsl --install -d Ubuntu
```

- Reboot if prompted.
- On first Ubuntu launch, create a UNIX username and password.
- Verify from PowerShell:

```powershell
wsl -l -v
```

You should see `Ubuntu` with `VERSION 2`.

## 2) Install Docker Engine inside Ubuntu (NOT Docker Desktop)

> **Do NOT use Docker Desktop for this SigNoz setup on Windows.** ClickHouse Keeper has been reported to segfault and restart-loop with exit code 139 under Docker Desktop's virtualization layer on Windows. Use WSL 2 + Docker Engine installed natively inside WSL. See the SigNoz Docker install guide: <https://signoz.io/docs/install/docker/>.

Run these commands **inside the Ubuntu WSL shell**:

```bash
# Install Docker Engine
curl -fsSL https://get.docker.com | sh

# Allow your user to run docker without sudo
sudo usermod -aG docker $USER

# Close and reopen the Ubuntu shell after usermod, then:
# Start Docker if systemd is not enabled
sudo service docker start

# Verify
docker ps
```

If Docker Desktop is installed, disable its WSL integration for Ubuntu: **Docker Desktop → Settings → Resources → WSL integration**. The `docker` command inside Ubuntu should use the native engine.

### Optional: give WSL at least 4 GB memory

SigNoz needs at least 4 GB allocated to Docker. Create or edit `C:\Users\<you>\.wslconfig` on Windows:

```ini
[wsl2]
memory=6GB
```

Then apply it from PowerShell:

```powershell
wsl --shutdown
```

Reopen Ubuntu and start Docker again (`sudo service docker start` if needed).

## 3) Deploy SigNoz with Foundry

> The legacy `install.sh` / bundled `deploy/` Docker Compose flow is deprecated since SigNoz v0.130.0 and is no longer maintained. Use Foundry. Reference: <https://signoz.io/docs/install/docker/>.

Run inside the Ubuntu WSL shell, from a directory where you want Foundry artifacts:

```bash
# Install Foundry
curl -fsSL https://signoz.io/foundry.sh | bash
```

Use the casting file from this repo: `infra/signoz/casting.yaml`. Its exact content is:

```yaml
apiVersion: v1alpha1
kind: Installation
metadata:
  name: signoz
spec:
  deployment:
    flavor: compose
    mode: docker
```

Copy it into your WSL working directory (or reference its path), then deploy:

```bash
foundryctl cast -f casting.yaml
```

Expected endpoints:

- SigNoz UI: <http://localhost:8080>
- OTLP gRPC: `localhost:4317`
- OTLP HTTP: `localhost:4318`

WSL 2 forwards localhost to Windows, so the Windows-hosted Node app can export traces to `http://localhost:4318` and you can open the SigNoz UI at `http://localhost:8080` from a Windows browser.

Verify containers:

```bash
docker ps
```

## 4) Configure Sentry (free Developer plan)

1. Create an account at <https://sentry.io> (free Developer plan, ~5k errors/month).
2. Create a **Node.js** project.
3. Copy the project DSN.
4. Put it in `.env` at the repo root:

```dotenv
PORT=3000
SENTRY_DSN=https://<key>@<org>.ingest.sentry.io/<project>
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318
DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres
NODE_ENV=development
```

If `SENTRY_DSN` is empty, Sentry initialization is skipped and the app still runs.

## 5) Run the app

From the repo root on Windows (PowerShell or terminal):

```bash
npm install
npm run dev
```

The app listens on `http://localhost:3000` by default. For the compiled build:

```bash
npm run build
npm start
```

## 6) Test with smoke script / curl

With the app running:

```bash
npm run smoke
```

Or run individual requests:

```bash
curl http://localhost:3000/health
curl "http://localhost:3000/search?q=' OR '1'='1"
curl "http://localhost:3000/ping?host=127.0.0.1"
curl http://localhost:3000/boom
```

`npm run smoke` prints one `[status] name path` line per endpoint with a short body snippet, catches network errors per request, and exits 0.

## 7) Where to observe results

| Tool | URL |
| --- | --- |
| GitHub Actions | <https://github.com/ArgTincho89/qa-security-poc/actions> |
| Code scanning (CodeQL) | <https://github.com/ArgTincho89/qa-security-poc/security/code-scanning> |
| Dependabot alerts | <https://github.com/ArgTincho89/qa-security-poc/security/dependabot> |
| Pull requests | <https://github.com/ArgTincho89/qa-security-poc/pulls> |
| Sentry | Your Sentry project UI (after configuring DSN) |
| SigNoz | <http://localhost:8080> (after Foundry deploy) |

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| `Cannot connect to the Docker daemon` inside Ubuntu | Start Docker: `sudo service docker start`. If you just ran `usermod -aG docker $USER`, close and reopen the WSL shell. |
| SigNoz containers keep restarting / OOM behavior | Increase WSL memory to at least 4 GB (recommended 6 GB) in `C:\Users\<you>\.wslconfig`, then `wsl --shutdown` and restart Docker. |
| ClickHouse Keeper exit code 139 / segfault | You are likely on Docker Desktop virtualization. Use native Docker Engine inside WSL 2, not Docker Desktop. See <https://signoz.io/docs/install/docker/>. |
| `foundryctl cast` or `forge`/`gauge` fails | Re-run with debug logs: `foundryctl cast -f casting.yaml --debug` (or add `--debug` to the failing command). |
| Smoke script shows `[ERR]` for all endpoints | The app is not running or `BASE_URL` is wrong. Start with `npm run dev` or set `BASE_URL=http://localhost:3000`. |
| `/search` returns DB error | Expected without a local Postgres `users` table; the response still demonstrates the concatenated SQL string. |

## Expected observations checklist

| Tool | Expected observation | Where to confirm |
| --- | --- | --- |
| CodeQL | 2 alerts: `js/sql-injection` in `/search` and `js/command-line-injection` in `/ping` | Code scanning alerts |
| Dependabot | Alert on `lodash@4.17.15` and an upgrade PR proposing a fixed version | Dependabot alerts + Pull requests |
| Sentry | Event with message `Demo error for Sentry`, stack trace, and environment `development` | Sentry issue/event detail after hitting `/boom` |
| SigNoz | Spans for Express requests; `pg` query span from `/search`; `child_process.exec` span from `/ping`; error span from `/boom` | SigNoz Traces UI at `http://localhost:8080` |
