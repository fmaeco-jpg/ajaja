// Bilingual DE/EN dictionary driven by Orca's UI locale (`orca.locale`).

const STRINGS = {
  de: {
    appTitle: 'DSH Orchestrator',
    appSubtitle: 'DeepSeek Harness · Selbsterweiterung · Mobilbereit',
    refresh: 'Aktualisieren',
    loading: 'Lade DSH Orchestrator…',
    noData: 'Noch keine Daten verfügbar.',
    tabCockpit: 'Cockpit',
    tabChat: 'DSH Chat',
    tabProfiles: 'Profile',
    tabOrchestrator: 'Orchestrator',
    tabSelfExtend: 'Self-Extend',
    tabIdeas: 'Ideen & Log',

    chatTitle: 'Nativer DeepSeek Harness Chat',
    chatSubtitle: 'Spricht direkt mit dem echten dsh-Prozess (--profile web / --profile headless --json).',
    chatPlaceholder: 'Schreib dem echten DeepSeek Harness (z. B. „Fasse dieses Repo zusammen“)…',
    chatSend: 'Senden',
    chatSending: 'DSH arbeitet…',
    chatNewSession: 'Neue Session',
    chatOpenWeb: 'DSH Web Chat starten & öffnen',
    chatOpenWebRunning: 'DSH Web Chat öffnen',
    chatStopWeb: 'DSH Web stoppen',
    chatSessionLabel: 'Session',
    chatReasoning: 'Reasoning',
    chatEmpty: 'Noch keine Nachrichten. Starte den nativen DSH Web Chat oben oder schreibe direkt hier.',
    chatMissingCliTitle: 'Nativer dsh-CLI nicht gefunden',
    chatMissingCliBody:
      'Installiere das echte DeepSeek Harness mit npm i -g @deepseek-ai/dsh (oder starte npx @deepseek-ai/dsh web). Es werden keine Fake-Antworten erzeugt.',
    chatNodeWarnTitle: 'Node.js-Version zu alt für @deepseek-ai/dsh',
    chatNodeWarnBody: 'Das offizielle @deepseek-ai/dsh benötigt Node ^24.22.3 oder >=26.13.1.',
    chatWebReady: 'Nativer DSH Web Chat läuft',
    chatWebIdle: 'Nativer DSH Web Chat gestoppt',
    chatDesktopReserved:
      'Hinweis: Das Profil "desktop" gehört laut dsh-CLI ausschließlich der Electron-App und wird nicht per CLI gestartet.',

    runtimeTitle: 'DSH Laufzeit & Gesundheit',
    doctorOk: 'Bereit',
    doctorWarn: 'Hinweise vorhanden',
    doctorError: 'Fehlt / Fehler',
    runDoctor: 'Health-Check',
    binaryMissing: 'nicht gefunden',
    focusedWorkspace: 'Aktiver Workspace',
    noFocusedWorkspace: 'Kein Workspace fokussiert',
    activeAgents: 'Aktive Agents',
    pendingApprovals: 'Wartende Freigaben',
    activeExtensions: 'Aktive Erweiterungen',
    runningHosts: 'Laufende Hosts',

    mobileTitle: 'Android / Mobile Web-Bridge',
    mobileRunning: 'Läuft',
    mobileStopped: 'Gestoppt',
    mobileStart: 'Bridge starten',
    mobileStop: 'Bridge stoppen',
    mobileRotate: 'Token rotieren',
    mobileHint:
      'Für Android über LAN/Tailscale in den Plugin-Einstellungen die Bind-Adresse 0.0.0.0 wählen und den Pairing-Token verwenden.',
    mobileLocalOnly: 'Nur lokal (127.0.0.1)',
    mobileLanEnabled: 'LAN / Tailscale (0.0.0.0)',
    openBrowser: 'Im Browser öffnen',

    profilesTitle: 'DeepSeek Harness Profile',
    profilesEmpty: 'Keine Profile in $DSH_HOME/profiles gefunden.',
    profileStart: 'Starten',
    profileStop: 'Stoppen',
    profileStopAll: 'Alle stoppen',
    profileLogs: 'Logs',
    profileLaunchTui: 'TUI starten',
    profileRunning: 'Läuft',
    profileIdle: 'Bereit',
    profilePlugins: 'Plugins',
    profileProviders: 'Provider',
    acpTitle: 'Native Chat / ACP-Anbindung',
    acpDesc: 'Empfohlenes Profil für Orca Native Chat (ACP-Bridge):',
    mcpTitle: 'MCP-Server für Agents & Orca Bots',
    mcpDesc:
      'Binde den DSH-Orchestrator als MCP-Server ein, damit Claude, Codex, DSH oder Android-erreichbare Orca Bots Ideen und Erweiterungen vorschlagen können.',

    workspacesTitle: 'Workspaces & Projekte',
    workspacesEmpty: 'Keine Workspaces gefunden.',
    openWorkspace: 'Öffnen',
    dispatchTitle: 'Aufgabe orchestrieren (Dispatch)',
    dispatchModeExisting: 'Aktueller / gewählter Workspace',
    dispatchModeNew: 'Neuer Worktree im Projekt',
    dispatchAgentLabel: 'Agent-ID',
    dispatchWorktreeLabel: 'Worktree-Name (optional)',
    dispatchPromptLabel: 'Anweisung / Aufgabe',
    dispatchPromptPlaceholder: 'Beschreibe die Aufgabe für den Agenten…',
    dispatchSend: 'Starten',
    sessionsTitle: 'Letzte Agent-Sessions',
    sessionsEmpty: 'Keine gespeicherten Sessions gefunden.',
    resume: 'Fortsetzen',
    automationsTitle: 'Geplante Automationen',
    automationsEmpty: 'Keine Automationen angelegt.',
    enable: 'Aktivieren',
    disable: 'Pausieren',
    delete: 'Löschen',
    hooksTitle: 'Orca Lifecycle-Hooks',
    hooksDenied: 'blockiert',

    selfExtTitle: 'Selbsterweiterungs-Workbench',
    selfExtDesc:
      'DSH erzeugt Entwürfe (Cordis-Plugins, Skills, Regeln, Automationen, Orca-Panels) automatisch. Aktivierung und Installation erst nach deiner Freigabe.',
    newDraftTitle: 'Neuen Erweiterungs-Entwurf erstellen',
    extNameLabel: 'Name',
    extNamePlaceholder: 'z. B. git-review-helper',
    extKindLabel: 'Typ',
    extInstructionLabel: 'Idee / Anweisung für den Entwurf',
    extInstructionPlaceholder: 'Was soll die Erweiterung tun? Welche Tools, Regeln oder Abläufe?',
    extScheduleLabel: 'Cron-Zeitplan (nur Automation)',
    extGenerate: 'Entwurf generieren',
    extApprove: 'Freigeben & aktivieren',
    extReject: 'Ablehnen',
    extRollback: 'Rollback',
    extRevise: 'Überarbeiten',
    extRevisePlaceholder: 'Änderungswunsch für neue Revision…',
    extPreviewFiles: 'Dateien & Sicherheits-Check',
    extEmpty: 'Noch keine Erweiterungs-Entwürfe vorhanden.',
    extScore: 'Score',
    extNoFindings: 'Keine Sicherheitswarnungen.',
    suggestionsTitle: 'Vorschläge aus Hook-Beobachtungen',

    kindDshPlugin: 'DSH Cordis-Plugin',
    kindSkill: 'Agent Skill (SKILL.md)',
    kindRule: 'Projekt-Regel (AGENTS.md)',
    kindAutomation: 'Orca Automation',
    kindOrcaPanel: 'Orca Panel-Plugin',

    statusDraft: 'Entwurf',
    statusPendingApproval: 'Wartet auf Freigabe',
    statusActive: 'Aktiv',
    statusRejected: 'Abgelehnt',
    statusRolledBack: 'Zurückgerollt',
    statusFailed: 'Fehler',

    ideasTitle: 'Ideen- & Anweisungs-Inbox',
    ideaTitleLabel: 'Titel',
    ideaTitlePlaceholder: 'Kurzer Name der Idee…',
    ideaAdd: 'Idee speichern',
    ideaToDraft: '→ Entwurf',
    ideaArchive: 'Archivieren',
    ideasEmpty: 'Noch keine Ideen gespeichert.',
    auditTitle: 'Aktivitäts- & Hook-Log',
    auditClear: 'Log leeren',
    auditEmpty: 'Noch keine Einträge.',
    close: 'Schließen',
    cancel: 'Abbrechen',

    notifyDraftTitle: 'DSH: Erweiterung wartet auf Freigabe',
    notifyAgentTitle: 'DSH: Agent wartet auf Eingabe'
  },
  en: {
    appTitle: 'DSH Orchestrator',
    appSubtitle: 'DeepSeek Harness · Self-Extending · Mobile Ready',
    refresh: 'Refresh',
    loading: 'Loading DSH Orchestrator…',
    noData: 'No data available yet.',
    tabCockpit: 'Cockpit',
    tabChat: 'DSH Chat',
    tabProfiles: 'Profiles',
    tabOrchestrator: 'Orchestrator',
    tabSelfExtend: 'Self-Extend',
    tabIdeas: 'Ideas & Log',

    chatTitle: 'Native DeepSeek Harness Chat',
    chatSubtitle: 'Talks directly to the real dsh process (--profile web / --profile headless --json).',
    chatPlaceholder: 'Ask the real DeepSeek Harness (e.g. "Summarize this repository")…',
    chatSend: 'Send',
    chatSending: 'DSH thinking…',
    chatNewSession: 'New session',
    chatOpenWeb: 'Start & open DSH Web Chat',
    chatOpenWebRunning: 'Open DSH Web Chat',
    chatStopWeb: 'Stop DSH Web',
    chatSessionLabel: 'Session',
    chatReasoning: 'Reasoning',
    chatEmpty: 'No messages yet. Launch the native DSH Web Chat above or send a message here.',
    chatMissingCliTitle: 'Native dsh CLI not found',
    chatMissingCliBody:
      'Install the real DeepSeek Harness via npm i -g @deepseek-ai/dsh (or run npx @deepseek-ai/dsh web). No fake answers are generated.',
    chatNodeWarnTitle: 'Node.js version too old for @deepseek-ai/dsh',
    chatNodeWarnBody: 'Official @deepseek-ai/dsh requires Node ^24.22.3 or >=26.13.1.',
    chatWebReady: 'Native DSH Web Chat running',
    chatWebIdle: 'Native DSH Web Chat stopped',
    chatDesktopReserved:
      'Note: Per dsh CLI rules, profile "desktop" is reserved for the Electron app and cannot be booted via CLI.',

    runtimeTitle: 'DSH Runtime & Health',
    doctorOk: 'Healthy',
    doctorWarn: 'Warnings',
    doctorError: 'Missing / Error',
    runDoctor: 'Health check',
    binaryMissing: 'not found',
    focusedWorkspace: 'Active workspace',
    noFocusedWorkspace: 'No focused workspace',
    activeAgents: 'Active agents',
    pendingApprovals: 'Pending approvals',
    activeExtensions: 'Active extensions',
    runningHosts: 'Running hosts',

    mobileTitle: 'Android / Mobile Web Bridge',
    mobileRunning: 'Running',
    mobileStopped: 'Stopped',
    mobileStart: 'Start bridge',
    mobileStop: 'Stop bridge',
    mobileRotate: 'Rotate token',
    mobileHint:
      'For Android access over LAN/Tailscale, set bind address to 0.0.0.0 in plugin settings and use the pairing token.',
    mobileLocalOnly: 'Local only (127.0.0.1)',
    mobileLanEnabled: 'LAN / Tailscale (0.0.0.0)',
    openBrowser: 'Open in browser',

    profilesTitle: 'DeepSeek Harness Profiles',
    profilesEmpty: 'No profiles found in $DSH_HOME/profiles.',
    profileStart: 'Start',
    profileStop: 'Stop',
    profileStopAll: 'Stop all',
    profileLogs: 'Logs',
    profileLaunchTui: 'Launch TUI',
    profileRunning: 'Running',
    profileIdle: 'Idle',
    profilePlugins: 'Plugins',
    profileProviders: 'Providers',
    acpTitle: 'Native Chat / ACP Bridge',
    acpDesc: 'Recommended profile for Orca Native Chat (ACP bridge):',
    mcpTitle: 'MCP Server for Agents & Orca Bots',
    mcpDesc:
      'Connect DSH Orchestrator as an MCP server so Claude, Codex, DSH, or mobile-reachable Orca Bots can submit ideas and extension drafts.',

    workspacesTitle: 'Workspaces & Projects',
    workspacesEmpty: 'No workspaces found.',
    openWorkspace: 'Open',
    dispatchTitle: 'Orchestrate task (Dispatch)',
    dispatchModeExisting: 'Current / selected workspace',
    dispatchModeNew: 'New worktree in project',
    dispatchAgentLabel: 'Agent ID',
    dispatchWorktreeLabel: 'Worktree name (optional)',
    dispatchPromptLabel: 'Instruction / task',
    dispatchPromptPlaceholder: 'Describe the task for the agent…',
    dispatchSend: 'Dispatch',
    sessionsTitle: 'Recent agent sessions',
    sessionsEmpty: 'No saved sessions found.',
    resume: 'Resume',
    automationsTitle: 'Scheduled automations',
    automationsEmpty: 'No automations configured.',
    enable: 'Enable',
    disable: 'Pause',
    delete: 'Delete',
    hooksTitle: 'Orca lifecycle hooks',
    hooksDenied: 'denied',

    selfExtTitle: 'Self-Extension Workbench',
    selfExtDesc:
      'DSH generates drafts (Cordis plugins, skills, rules, automations, Orca panels) automatically. Activation and installation require your approval.',
    newDraftTitle: 'Create new extension draft',
    extNameLabel: 'Name',
    extNamePlaceholder: 'e.g. git-review-helper',
    extKindLabel: 'Kind',
    extInstructionLabel: 'Idea / instruction for draft',
    extInstructionPlaceholder: 'What should the extension do? Which tools, rules, or workflows?',
    extScheduleLabel: 'Cron schedule (automation only)',
    extGenerate: 'Generate draft',
    extApprove: 'Approve & activate',
    extReject: 'Reject',
    extRollback: 'Rollback',
    extRevise: 'Revise',
    extRevisePlaceholder: 'Change request for new revision…',
    extPreviewFiles: 'Files & safety scan',
    extEmpty: 'No extension drafts yet.',
    extScore: 'Score',
    extNoFindings: 'No safety warnings.',
    suggestionsTitle: 'Suggestions from hook observations',

    kindDshPlugin: 'DSH Cordis plugin',
    kindSkill: 'Agent skill (SKILL.md)',
    kindRule: 'Project rule (AGENTS.md)',
    kindAutomation: 'Orca automation',
    kindOrcaPanel: 'Orca panel plugin',

    statusDraft: 'Draft',
    statusPendingApproval: 'Pending approval',
    statusActive: 'Active',
    statusRejected: 'Rejected',
    statusRolledBack: 'Rolled back',
    statusFailed: 'Failed',

    ideasTitle: 'Ideas & Instructions Inbox',
    ideaTitleLabel: 'Title',
    ideaTitlePlaceholder: 'Short title for the idea…',
    ideaAdd: 'Save idea',
    ideaToDraft: '→ Draft',
    ideaArchive: 'Archive',
    ideasEmpty: 'No ideas saved yet.',
    auditTitle: 'Activity & Hook Log',
    auditClear: 'Clear log',
    auditEmpty: 'No entries yet.',
    close: 'Close',
    cancel: 'Cancel',

    notifyDraftTitle: 'DSH: Extension awaits approval',
    notifyAgentTitle: 'DSH: Agent waiting for input'
  }
}

/**
 * Resolves BCP-47 locale tag to `'de' | 'en'`.
 * @param {string | null | undefined} raw
 * @returns {'de' | 'en'}
 */
export function localeOf(raw) {
  return String(raw ?? '').toLowerCase().startsWith('de') ? 'de' : 'en'
}

/**
 * Translates a key in the chosen locale.
 * @param {'de' | 'en' | string} locale
 * @param {string} key
 * @returns {string}
 */
export function t(locale, key) {
  const lang = localeOf(locale)
  return STRINGS[lang]?.[key] ?? STRINGS.en[key] ?? key
}

/**
 * Maps extension kind to display label key.
 * @param {'de' | 'en' | string} locale
 * @param {string} kind
 */
export function kindLabel(locale, kind) {
  const map = {
    'dsh-plugin': 'kindDshPlugin',
    skill: 'kindSkill',
    rule: 'kindRule',
    automation: 'kindAutomation',
    'orca-panel': 'kindOrcaPanel'
  }
  return t(locale, map[kind] ?? kind)
}

/**
 * Maps extension status to display label.
 * @param {'de' | 'en' | string} locale
 * @param {string} status
 */
export function statusLabel(locale, status) {
  const map = {
    draft: 'statusDraft',
    pending_approval: 'statusPendingApproval',
    active: 'statusActive',
    rejected: 'statusRejected',
    rolled_back: 'statusRolledBack',
    failed: 'statusFailed'
  }
  return t(locale, map[status] ?? status)
}
