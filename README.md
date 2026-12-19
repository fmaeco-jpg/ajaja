# DSH Orchestrator — Orca Plugin

Ein **plattformübergreifendes Orca-Plugin** (Manifest Format 2, Zero-Build, MIT), das **DeepSeek Harness (`dsh`)** als selbst-erweiternden Orchestrator und Assistenten in **Orca Desktop**, **Browser-Clients (`orca serve`)** und **Orca Android / Mobile** einbindet.

## Highlights

- **Plattformübergreifende DSH-Laufzeit** (`macOS`, `Linux`, `Windows`):
  - Erkennt `dsh`, `dsh-tui`, `node`, `$DSH_HOME/profiles` und optional `tmux`
  - Direkte Prozesssteuerung über `child_process.spawn` (kein `tmux`-Zwang), optionales `tmux`-Backend unter Unix
  - Live-Log-Ringpuffer, Log-Dateien, URL-Erkennung, Idle-Auto-Stop und `Health-Check` (`doctor`)
- **Selbsterweiterungs-Workbench mit Freigabe-Gate (`draft-approve`)**:
  - Erzeugt echte Artefakte aus Ideen, Projekten und Anweisungen:
    - **DSH Cordis-Plugin** (`package.json`, `index.mjs`, `cordis.patch.json`, `README.md`, `tests/plugin.test.mjs`)
    - **Agent Skill** (`skills/<slug>/SKILL.md`)
    - **Projekt-Regel** (`rules/<slug>.md` / `AGENTS.md`-kompatibel)
    - **Orca Automation** (`automation.json` → Registrierung via `automation.create`)
    - **Orca Panel-Plugin-Scaffold** (`orca-plugin.json` v2 + `src/panel.tsx`)
  - Automatischer **Sicherheits- & Pfad-Scan** (`eval`, `new Function`, `rm -rf`, hardcoded Secrets, kaputtes JSON, Path-Traversal) mit Score `0–100`
  - Lebenszyklus: `Entwurf` → `Wartet auf Freigabe` → **`Freigeben & aktivieren`** / `Ablehnen` / `Überarbeiten` / **`Rollback`** mit SHA-256-Hashes & versionierten Snapshots
- **Volle Orca-Orchestrator-Anbindung**:
  - Workspaces & Projekte anzeigen und öffnen, Aufgaben an bestehende oder neue Git-Worktrees dispatchen (`workspace.create`, `agent.launch`), vergangene Agent-Sessions fortsetzen (`agent.resume`), Automationen pausieren/löschen (`automation.*`)
  - **4 Events**: `workspace.changed`, `workspace.created`, `workspace.removed`, `agent.status.changed`
  - **6 Lifecycle-Hooks**: `workspace.create.after`, `agent.launch.before` (mit striktem Local-only/Non-WSL-Schutz), `agent.prompt.before`, `agent.tool.before`, `agent.tool.after`, `editor.save.before`
  - **Muster-Erkennung**: wiederholte Hook-Beobachtungen werden als Self-Extension-Vorschläge im Tab **Self-Extend** angeboten
- **Android / Mobile & Browser-Companion**:
  - **Desktop**: natives TSX-Components-Panel (`src/panel.tsx`, 5 Tabs: *Cockpit*, *Profile*, *Orchestrator*, *Self-Extend*, *Ideen & Log*)
  - **Browser-Clients (`orca serve`)**: eigenständiges Zero-Network HTML-Panel (`src/companion/index.html`)
  - **Android / Smartphone**: opt-in HTTP-Web-Companion (`src/worker/mobile-server.js`) mit Bearer-Pairing-Token (`crypto.timingSafeEqual`), SSE-Live-Updates, REST-API und Streamable-HTTP-MCP-Endpunkt (`/mcp`)
  - Zusätzlich Push-/Desktop-Benachrichtigungen für wartende Agents und neue Erweiterungs-Entwürfe (über Orca an Mobile gespiegelt)
- **Standalone MCP-Server (stdio, JSON-RPC 2.0)**:
  - `src/mcp/server.js` (ohne externe Dependencies) für Claude Code, Codex, DSH oder Orca Bots – liest `$DSH_ORCHESTRATOR_HOME/state.json` und legt Ideen/Entwürfe in `mcp-inbox/` ab
- **Zweisprachig (DE/EN)**: folgt automatisch `orca.locale`

## Architektur

```text
orca-plugin.json                 # Manifest v2 (trusted-worker, pluginApi 1, >=1.4.260)
src/
  protocol.ts                    # Typisierter Panel ↔ Worker Vertrag (PluginRequests / PluginPanelEvents)
  panel.tsx                      # Zero-Build TSX Components-Panel (Orca Desktop)
  panel.check.ts                 # Szenarien für `orca plugin check` / `shot`
  panel/                         # Modulare UI-Tabs & Atoms
  companion/index.html           # Zero-Network HTML-Panel (Desktop + Browser/orca serve)
  shared/                        # Konstanten, DE/EN i18n, Utility-Helpers
  worker/
    main.js                      # Worker Entry (default export activate / deactivate)
    store.js                     # Orca storage + geteilter MCP-Snapshot + mcp-inbox
    dsh-runtime.js               # DSH-Erkennung, Profil-Scanner, Prozess-Supervisor
    self-extend.js               # Generator, Sicherheits-Scan, Aktivierung & Rollback
    orchestrator.js              # Orca Host-API Wrapper
    hooks.js                     # Lifecycle-Hooks + Muster-Vorschläge
    acp-bridge.js                # ACP-Profilwahl & CLI-/MCP-Snippets
    mobile-server.js             # Opt-in Mobile/Android Web-UI, SSE, REST & HTTP-MCP
  mcp/server.js                  # Standalone stdio MCP-Server (JSON-RPC 2.0)
scripts/validate-plugin.mjs      # Lokaler Manifest- & Regel-Validator
tests/                           # Node 22 Testsuite (node:test)
```

## Installation in Orca (Entwicklungsmodus)

1. In Orca: **Settings → Plugins → Plugins aktivieren → ⋯ → Development folders…**
2. Dieses Repository-Verzeichnis auswählen und Berechtigungen prüfen/freigeben.
3. Oder per CLI (unter Linux außerhalb von Orca-Terminals `orca-ide` statt `orca`):

```bash
orca plugin validate .
orca plugin dev watch .
orca plugin check .
orca plugin test .
```

## Android / Mobile Web-Bridge aktivieren

1. Im Tab **Cockpit** auf **Bridge starten** klicken (standardmäßig sicher nur auf `127.0.0.1:47831`).
2. Für Zugriff vom **Android-Gerät** im LAN oder über **Tailscale**:
   - In **Settings → Plugins → DSH Orchestrator** die Option **Mobile bridge bind address** auf `LAN / Tailscale (0.0.0.0)` stellen.
   - Die angezeigte **Pairing-URL** (inkl. Token) im Android-Browser oder in einem Orca-Mobile-Tab öffnen.
   - Token kann jederzeit über **Token rotieren** erneuert werden (gespeichert in Orca `secrets:own`).

> **Hinweis:** Über die Pairing-URL lassen sich auch unterwegs **Status prüfen, Profile starten/stoppen, Ideen einreichen, Aufgaben dispatchen und Self-Extension-Entwürfe freigeben/ablehnen/zurückrollen**.

## MCP-Anbindung

Den im Tab **Profile** angezeigten Befehl ausführen (Beispiel):

```bash
claude mcp add dsh-orchestrator -e DSH_ORCHESTRATOR_HOME=~/.dsh-orchestrator -- node <pfad>/src/mcp/server.js
```

Verfügbare MCP-Tools: `dsh_status`, `dsh_list_profiles`, `dsh_list_extensions`, `dsh_list_ideas`, `dsh_add_idea`, `dsh_draft_extension`.

## Entwicklung & Tests

```bash
npm run validate    # Manifest-, Pfad-, Limit- & Host-API-Prüfung
npm test            # Alle Unit- & Worker-Integrationstests (Node 20+)
npm run check       # validate + test zusammen
```

## Veröffentlichung im Orca Community Directory

1. GitHub-Topic `orca-plugin` setzen: `gh repo edit --add-topic orca-plugin`
2. Version taggen und pushen: `git tag -a v0.1.0 -m v0.1.0 && git push origin v0.1.0`
3. Status prüfen unter `https://orca.dev/plugins/fmaeco-jpg/ajaja`

## Lizenz

MIT – siehe [`LICENSE`](./LICENSE).
