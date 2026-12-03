# Herdr Exercises for This POC

Herdr is the terminal/workspace manager already hosting the OpenCode session used for this repo. Unlike the other four tools, it is not something you observe in a dashboard - you **use it to orchestrate** the lab. This guide uses the installed `hc` CLI (v0.1.23, at `C:\Users\marti\AppData\Local\Programs\herdr-core\hc.exe`).

## Concepts (verified from herdr.dev and `hc --help`)

- A **space** groups work per repo; **tabs** are persistent terminals, one per task.
- Terminals survive app restarts/crashes: `herdr-core` is the small server on the machine, and `hc` is its CLI.
- The sidebar classifies tabs as **working**, **done**, or **needs you**.
- Any program can report status to Herdr via the OSC 7501 escape sequence, so even a plain script can appear as an agent.
- Config is plain files under `~/.config/herdr-app` (`AGENTS.md`, `settings.json`, `keys.json`, `layouts/`, `mods/`, `themes/`, ...). CLI settings live in `~/.config/herdr-core/config.toml`.

## Exercise 1 - Set up named tabs for the lab

In your Herdr space for `qa-security-poc`, open three tabs and run:

```powershell
# Tab 1: the app (persistent, watch logs)
npm run dev

# Tab 2: the smoke + injection checks
npm run smoke

# Tab 3: SigNoz readiness helper
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/signoz-up.ps1
```

With `hc` you can do the same from any terminal, keeping each program alive even after you detach:

```powershell
hc run --bg --name server "npm run dev"
hc run --bg --name smoke  "npm run smoke"
hc ls                       # list live terminals
hc read server --lines 50   # screen + history without attaching
hc attach server            # take it over; ctrl+\ detaches
```

**What to notice:** the server tab keeps running after you switch tabs; `hc read` returns status only while a program is `working`/`blocked`/`error`, which is how Herdr avoids flooding you with output.

## Exercise 2 - Delegate a verification to a background helper

`hc run --bg` starts a helper agent in its own terminal. Give it a bounded task and an explicit report-back instruction:

```powershell
hc run --bg --name reviewer claude "Run npm run smoke in this repo, then report with hc send $HC_TERMINAL_ID which endpoints were vulnerable vs safe. Read-only: do not edit files."
```

While it works, the tab shows `working`. Follow it with:

```powershell
hc get reviewer              # observed state/status
hc wait reviewer             # wait until it stops
hc read --lines 100 reviewer # screen plus history
```

When the helper needs a decision (e.g. "should I hit /boom?"), the tab moves to **needs you**. Answer with:

```powershell
hc send reviewer "Yes, trigger /boom once and report the Sentry issue id."
```

The helper reports back as `<hc from="reviewer" reach="hc send t...">...</hc>` - the same pattern can be used from a child agent to its parent. This is the practical meaning of "agent traffic control": many terminals, one place to watch them.

Useful variants:

```powershell
hc label reviewer verdict=pass   # tag a terminal
hc interrupt reviewer            # press the stop key
hc kill reviewer                 # end the program
hc rm reviewer                   # remove a finished terminal
hc events                        # follow all changes live
```

## Exercise 3 - Make a script show status in Herdr (OSC 7501)

Any script can publish the same `working`/`done`/`blocked` states an agent reports. Add a status line to a local copy of the smoke script and run it as its own tab:

```powershell
# In PowerShell, emit OSC 7501 directly (state= working|blocked|done|error):
Write-Host "$([char]27)]7501;state=working:app=qa-smoke$([char]7)"
npm run smoke
Write-Host "$([char]27)]7501;state=done:app=qa-smoke$([char]7)"
```

Herdr then shows the tab as an agent with state `qa-smoke`. Exercise: run it with `state=blocked:app=qa-smoke` before the smoke command and observe the sidebar change, then clear it with `done`.

## Exercise 4 - Customize Herdr itself

The config directory is meant to be edited while you use the tool:

```powershell
Get-ChildItem "$env:USERPROFILE\.config\herdr-app"      # AGENTS.md, layouts/, mods/, themes/, settings.json
Get-Content "$env:USERPROFILE\.config\herdr-core\config.toml"
```

Ideas that fit this POC:

- Add a **layout** with tabs named `app`, `smoke`, `signoz`, `sentry` so the whole lab opens in one keystroke.
- Put repo-specific instructions in the space's `AGENTS.md`: "when asked to test SQLi, use docs/EXPERIMENTS.md payloads; never edit src/server.ts unless asked".
- Use a **mod**/theme to color vulnerable vs safe terminals differently.

Edit config files with the agent inside Herdr and reopen the space to see the change take effect.

## Exercise 5 - Optional: a second machine

`hc machine add <name>` registers another machine over SSH, so the same tabs can run remotely:

```powershell
hc machine ls
hc machine add <name>
hc run --on <name> "cd qa-security-poc && npm run smoke"
```

On Windows, `hc server status` does not start a core; core startup is handled by the desktop app. Keep this exercise for a Linux box if you have one.

## Why this belongs in the POC

| Tool | What you learn | Herdr's role |
| --- | --- | --- |
| CodeQL | static data flow | run the workflow in a tab, read the alert with a helper |
| Dependabot | dependency risk | review the six PRs while the app stays up in another tab |
| Sentry | error grouping | trigger `/boom` from one tab, watch the issue appear in a browser |
| SigNoz | runtime traces | keep the stack alive with `signoz-up.ps1` in a dedicated tab |
| Herdr | agent/work orchestration | the workspace where all of the above happens, with persistent tabs and helper agents |

## Quick reference

```powershell
hc ls                        # live terminals (--all includes finished; --table forces table)
hc run --bg --name x "cmd"   # start detached, persistent
hc read x --lines 100        # screen + history
hc attach x                  # take over (ctrl+\ detaches)
hc send x "text"             # paste + Enter
hc wait x                    # wait for exit (--children all: all helpers)
hc get x                     # state/status only
hc label x k=v               # tags
hc kill x / hc rm x          # stop / remove
hc events                    # live change feed
hc machine add|ls            # remote machines
hc --skill                   # full agent guidance
```
