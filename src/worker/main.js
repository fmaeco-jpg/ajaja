// Orca trusted-worker entry point for DSH Orchestrator.
// Coordinates DSH runtime management, self-extension lifecycle, Orca orchestration,
// lifecycle hooks, MCP inbox sync, status bar updates and optional mobile/Android bridge.

import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  DEFAULT_AGENT,
  DEFAULT_DSH_BINARY,
  DEFAULT_MOBILE_HOST,
  DEFAULT_MOBILE_PORT,
  DEFAULT_PROFILE,
  EXTENSION_KINDS,
  SECRET_KEYS
} from '../shared/constants.js'
import { localeOf, t } from '../shared/i18n.js'
import { errorMessage, makeId, truncate } from '../shared/util.js'
import { buildAcpSnippet, buildMcpSnippet, selectAcpProfile } from './acp-bridge.js'
import {
  createRuntimeManager,
  DSH_NODE_ENGINE_HINT,
  isNodeCompatibleWithDsh,
  resolveDshHome,
  runDoctor,
  runHeadlessChatTurn,
  scanProfiles
} from './dsh-runtime.js'
import { derivePatternSuggestions, registerHooks } from './hooks.js'
import { generatePairingToken, createMobileServer } from './mobile-server.js'
import { createOrchestrator } from './orchestrator.js'
import {
  activateExtensionOnDisk,
  createExtensionDraft,
  reviseExtensionRecord,
  rollbackExtensionOnDisk
} from './self-extend.js'
import { createStore, resolveExtensionRoot } from './store.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PLUGIN_ROOT = path.resolve(__dirname, '..', '..')

let activeCleanup = null

function defaultSettings() {
  return {
    dshHome: '',
    dshBinary: DEFAULT_DSH_BINARY,
    defaultProfile: DEFAULT_PROFILE,
    processMode: 'direct',
    autoStopSeconds: 0,
    extensionRoot: '',
    approvalPolicy: 'draft-approve',
    enableHooks: true,
    injectContextHook: false,
    defaultAgent: DEFAULT_AGENT,
    mobileBridgeEnabled: false,
    mobileBridgeHost: DEFAULT_MOBILE_HOST,
    mobileBridgePort: DEFAULT_MOBILE_PORT,
    notifyOnExtensionDraft: true,
    notifyOnAgentWaiting: true
  }
}

/** @param {any} orca */
export default async function activate(orca) {
  const store = createStore(orca)
  const orchestrator = createOrchestrator(orca)
  const disposables = []

  let settings = defaultSettings()
  let locale = 'de'
  let dshHome = resolveDshHome('')
  let extensionRoot = resolveExtensionRoot('')
  let runtime = createRuntimeManager({ extensionRoot, dshBinary: settings.dshBinary })
  let cachedScannedProfiles = []
  let cachedBinaries = {
    dsh: { name: 'dsh', found: false, path: null, version: null },
    npx: { name: 'npx', found: false, path: null, version: null },
    dshTui: { name: 'dsh-tui', found: false, path: null, version: null },
    tmux: { name: 'tmux', found: false, path: null, version: null },
    node: { name: 'node', found: true, path: process.execPath, version: process.version }
  }
  let cachedNodeCompatible = isNodeCompatibleWithDsh(process.version)
  let cachedDoctor = { ok: true, checks: [], checkedAt: 0 }
  let cachedWorkspaces = []
  let cachedExtensions = []
  let chatSessionId = null
  let chatMessages = []
  let chatBusy = false
  let lastNotifiedAgents = new Map()
  let pollTimer = null
  let disposed = false

  function log(msg) {
    try {
      orca.log?.(msg)
    } catch {
      // Ignore if host already shutting down
    }
  }

  function postPanel(event, payload) {
    try {
      orca.panels?.post?.(event, payload)
    } catch {
      // Fire-and-forget per Orca docs
    }
  }

  async function loadSettings() {
    try {
      const res = await orca.host.call('settings.get', {})
      settings = { ...defaultSettings(), ...(res?.settings ?? {}) }
    } catch {
      settings = defaultSettings()
    }
    dshHome = resolveDshHome(settings.dshHome)
    extensionRoot = resolveExtensionRoot(settings.extensionRoot)
    runtime.setBinary(settings.dshBinary || DEFAULT_DSH_BINARY)
    const savedLocale = await store.getLocale()
    if (savedLocale) locale = localeOf(savedLocale)
  }

  async function getOrCreateMobileToken() {
    try {
      const res = await orca.host.call('secrets.get', { key: SECRET_KEYS.mobileToken })
      if (res?.value) return res.value
      const fresh = generatePairingToken()
      await orca.host.call('secrets.set', { key: SECRET_KEYS.mobileToken, value: fresh })
      return fresh
    } catch {
      return generatePairingToken()
    }
  }

  function getRunningDshWebHost() {
    return (
      runtime.list().find((h) => h.profile === 'web' && h.running && h.url) ?? null
    )
  }

  function buildChatState() {
    const webHost = getRunningDshWebHost()
    return {
      sessionId: chatSessionId,
      messages: chatMessages.slice(-60),
      busy: chatBusy,
      nodeCompatible: cachedNodeCompatible,
      requiredNodeRange: DSH_NODE_ENGINE_HINT,
      dshFound: Boolean(cachedBinaries.dsh?.found),
      npxFound: Boolean(cachedBinaries.npx?.found),
      webUrl: webHost?.url ?? null,
      webRunning: Boolean(webHost?.running)
    }
  }

  async function sendChatMessage(input) {
    const prompt = String(input?.prompt ?? '').trim()
    if (!prompt) throw new Error('prompt is required')
    const focused = input?.workspaceId
      ? cachedWorkspaces.find((w) => w.id === input.workspaceId)
      : await orchestrator.readFocusedWorkspace()
    const wsId = input?.workspaceId || focused?.workspaceId || 'global'
    const cwd = cachedWorkspaces.find((w) => w.id === wsId)?.path || process.cwd()

    chatMessages.push({
      id: makeId('msg'),
      role: 'user',
      text: prompt,
      sessionId: chatSessionId,
      at: Date.now()
    })
    chatBusy = true
    notifyChange('chat.send.start')

    try {
      const res = await runHeadlessChatTurn({
        prompt,
        cwd,
        sessionId: chatSessionId,
        dshBinary: settings.dshBinary || DEFAULT_DSH_BINARY,
        permissionMode: input?.permissionMode || null,
        allowNpx: false
      })
      if (res.sessionId) chatSessionId = res.sessionId
      if (res.ok) {
        chatMessages.push({
          id: makeId('msg'),
          role: 'assistant',
          text: res.answer || '(empty response)',
          reasoning: res.reasoning || undefined,
          sessionId: chatSessionId,
          at: Date.now()
        })
      } else {
        chatMessages.push({
          id: makeId('msg'),
          role: 'error',
          text: res.error || 'dsh command failed',
          reasoning: res.reasoning || undefined,
          sessionId: chatSessionId,
          at: Date.now()
        })
      }
      await store.appendAudit({
        source: 'orchestrator',
        level: res.ok ? 'info' : 'error',
        action: 'chat.send',
        detail: `${res.ok ? 'ok' : 'error'}: ${truncate(prompt, 70)}`
      })
    } finally {
      chatBusy = false
      notifyChange('chat.send.done')
    }
    return buildChatState()
  }

  function resetChatSession() {
    chatSessionId = null
    chatMessages = []
    chatBusy = false
    notifyChange('chat.reset')
    return buildChatState()
  }

  async function ensureDshWeb(input = {}) {
    return startProfile({ profile: 'web', workspaceId: input?.workspaceId ?? null })
  }

  const mobile = createMobileServer({
    getStatus: () => buildSnapshot(false),
    getChatState: () => buildChatState(),
    sendChat: (input) => sendChatMessage(input),
    resetChat: () => resetChatSession(),
    ensureDshWeb: () => ensureDshWeb({}),
    getDshWebUrl: () => getRunningDshWebHost()?.url ?? null,
    addIdea: (input) => addIdea(input),
    draftExtension: (input) => draftExtension(input),
    dispatch: (input) => dispatchTask(input),
    startProfile: (profile) => startProfile({ profile }),
    stopProfile: (profile) => stopProfile({ profile }),
    approveExtension: (id) => approveExtension({ id }),
    rejectExtension: (id) => rejectExtension({ id }),
    rollbackExtension: (id) => rollbackExtension({ id })
  })

  function notifyChange(reason) {
    const updatedAt = Date.now()
    postPanel('state.updated', { reason, updatedAt })
    mobile.broadcast(reason)
  }

  async function refreshRuntime(runHealthCheck = false) {
    cachedScannedProfiles = await scanProfiles(dshHome)
    if (runHealthCheck || !cachedDoctor.checkedAt) {
      const check = await runDoctor({
        dshHome,
        extensionRoot,
        dshBinary: settings.dshBinary || DEFAULT_DSH_BINARY,
        mobile: mobile.status()
      })
      cachedBinaries = check.binaries
      cachedNodeCompatible = Boolean(check.nodeCompatible)
      cachedDoctor = check.doctor
    }
  }

  async function syncStatusBar(focusedWorkspace, agents, extensions) {
    const running = runtime.list().filter((h) => h.running).length
    const pending = extensions.filter(
      (e) => e.status === 'pending_approval' || e.status === 'draft'
    ).length
    const waiting = agents.filter((a) => a.state === 'waiting' || a.state === 'blocked').length

    let text = 'DSH'
    let tone = 'neutral'
    if (pending > 0) {
      text = `DSH · ${pending}!`
      tone = 'warning'
    } else if (waiting > 0) {
      text = `DSH · ${waiting}`
      tone = 'warning'
    } else if (running > 0) {
      text = `DSH · ${running}`
      tone = 'success'
    }
    const tooltip = [
      `DSH Orchestrator`,
      focusedWorkspace ? `Workspace: ${focusedWorkspace.displayName}` : 'No focused workspace',
      `Running hosts: ${running}`,
      `Pending approvals: ${pending}`,
      `Waiting agents: ${waiting}`,
      mobile.status().running ? 'Mobile bridge: ON' : 'Mobile bridge: OFF'
    ].join('\n')
    await orchestrator.updateStatusBar({ text, tone, tooltip })
  }

  async function buildSnapshot(refreshRuntimeNow = false) {
    if (refreshRuntimeNow) {
      await loadSettings()
      await refreshRuntime(true)
    }
    const [focusedWorkspace, workspaces, projects, agents, sessions, automations, ideas, extensions, auditLog, hookStats, patternCounts] =
      await Promise.all([
        orchestrator.readFocusedWorkspace(),
        orchestrator.listWorkspaces(),
        orchestrator.listProjects(),
        orchestrator.listAgents(),
        orchestrator.listSessions(12),
        orchestrator.listAutomations(),
        store.getIdeas(),
        store.getExtensions(),
        store.getAuditLog(),
        store.getHookStats(),
        store.getPatternCounts()
      ])

    cachedWorkspaces = workspaces
    cachedExtensions = extensions

    const wsId = focusedWorkspace?.workspaceId ?? 'global'
    const profiles = runtime.mergeProfiles(cachedScannedProfiles, wsId)
    const acpRecommendedProfile = selectAcpProfile(profiles)

    const snapshot = {
      locale,
      runtime: {
        dshHome,
        extensionRoot,
        platform: process.platform,
        isWindows: process.platform === 'win32',
        binaries: cachedBinaries,
        nodeCompatible: cachedNodeCompatible,
        requiredNodeRange: DSH_NODE_ENGINE_HINT,
        profiles,
        acpRecommendedProfile,
        acpSnippet: buildAcpSnippet({
          dshBinary: settings.dshBinary || DEFAULT_DSH_BINARY,
          profile: acpRecommendedProfile
        }),
        mcpSnippet: buildMcpSnippet({ pluginRoot: PLUGIN_ROOT, extensionRoot }),
        mobile: mobile.status(),
        doctor: cachedDoctor
      },
      focusedWorkspace,
      workspaces,
      projects,
      agents,
      sessions,
      automations,
      extensions,
      ideas,
      suggestions: derivePatternSuggestions(patternCounts),
      auditLog,
      hookStats,
      chat: buildChatState(),
      updatedAt: Date.now()
    }

    await syncStatusBar(focusedWorkspace, agents, extensions)
    // Keep shared snapshot updated for standalone MCP stdio server (best effort)
    void store.writeSharedSnapshot(extensionRoot, snapshot).catch(() => undefined)
    return snapshot
  }

  async function startProfile({ profile, workspaceId = null, mode = null }) {
    const focused = workspaceId
      ? cachedWorkspaces.find((w) => w.id === workspaceId)
      : await orchestrator.readFocusedWorkspace()
    const wsId = workspaceId || focused?.workspaceId || 'global'
    const cwd =
      cachedWorkspaces.find((w) => w.id === wsId)?.path ||
      process.cwd()

    const host = await runtime.start({
      profile,
      workspaceId: wsId,
      cwd,
      mode: mode || settings.processMode || 'direct'
    })
    await store.appendAudit({
      source: 'orchestrator',
      action: 'profile.start',
      detail: `${profile} (${host.mode}) -> ${host.running ? host.url || `pid ${host.pid}` : host.lastError || 'failed'}`
    })
    notifyChange('profile.start')
    const profiles = runtime.mergeProfiles(cachedScannedProfiles, wsId)
    return profiles.find((p) => p.name === profile) ?? {
      name: profile,
      dir: '',
      configPath: null,
      plugins: [],
      providers: [],
      hasWeb: profile === 'web',
      ...host
    }
  }

  async function stopProfile({ profile, workspaceId = null }) {
    const focused = workspaceId ? null : await orchestrator.readFocusedWorkspace()
    const wsId = workspaceId || focused?.workspaceId || 'global'
    const stopped = await runtime.stop({ profile, workspaceId: wsId })
    await store.appendAudit({
      source: 'orchestrator',
      action: 'profile.stop',
      detail: `${profile}: ${stopped ? 'stopped' : 'not running'}`
    })
    notifyChange('profile.stop')
    return { stopped }
  }

  async function addIdea(input) {
    const title = String(input?.title ?? '').trim()
    const instruction = String(input?.instruction ?? '').trim()
    if (!title || !instruction) throw new Error('title and instruction are required')
    const kind = EXTENSION_KINDS.includes(input?.kind) ? input.kind : 'dsh-plugin'
    const now = Date.now()
    const idea = {
      id: makeId('idea'),
      title: truncate(title, 120),
      instruction: truncate(instruction, 4000),
      kind,
      projectId: input?.projectId ?? null,
      projectName: input?.projectName ?? null,
      projectPath: input?.projectPath ?? null,
      source: input?.source ?? 'panel',
      status: 'open',
      linkedExtensionId: null,
      createdAt: now,
      updatedAt: now
    }
    const ideas = await store.getIdeas()
    await store.setIdeas([idea, ...ideas])
    await store.appendAudit({
      source: idea.source === 'mcp' ? 'mcp' : idea.source === 'mobile' ? 'mobile' : 'self-extend',
      action: 'idea.add',
      detail: `${idea.title} (${idea.kind})`
    })
    postPanel('idea.added', { id: idea.id, title: idea.title })
    notifyChange('idea.add')
    return idea
  }

  async function draftExtension(input) {
    const name = String(input?.name ?? '').trim()
    const instruction = String(input?.instruction ?? '').trim()
    if (!name || !instruction) throw new Error('name and instruction are required')
    const kind = EXTENSION_KINDS.includes(input?.kind) ? input.kind : 'dsh-plugin'

    const record = createExtensionDraft({
      name,
      kind,
      instruction,
      description: input?.description,
      projectName: input?.projectName ?? null,
      projectPath: input?.projectPath ?? null,
      schedule: input?.schedule,
      agent: input?.agent || settings.defaultAgent || DEFAULT_AGENT,
      sourceIdeaId: input?.sourceIdeaId ?? null,
      approvalPolicy: settings.approvalPolicy || 'draft-approve'
    })
    const extensions = await store.getExtensions()
    cachedExtensions = [record, ...extensions]
    await store.setExtensions(cachedExtensions)
    await store.appendAudit({
      source: 'self-extend',
      action: 'extension.draft',
      detail: `${record.name} (${record.kind} v${record.version}) score=${record.validation.score}`
    })
    postPanel('extension.changed', { id: record.id, status: record.status })
    notifyChange('extension.draft')
    if (settings.notifyOnExtensionDraft) {
      await orchestrator.notify(t(locale, 'notifyDraftTitle'), `${record.name} (${record.kind})`)
    }
    return record
  }

  async function approveExtension({ id, installIntoProject = false }) {
    const extensions = await store.getExtensions()
    const idx = extensions.findIndex((e) => e.id === id)
    if (idx < 0) throw new Error(`Extension not found: ${id}`)
    const current = extensions[idx]
    let next = { ...current }

    try {
      const { targetPath } = await activateExtensionOnDisk({
        extensionRoot,
        record: current,
        installIntoProject
      })
      next.targetPath = targetPath

      if (current.kind === 'automation') {
        const autoFile = current.files.find((f) => f.path === 'automation.json')
        if (autoFile) {
          const spec = JSON.parse(autoFile.content)
          const res = await orchestrator.createAutomation({
            name: spec.name,
            prompt: spec.prompt,
            agent: spec.agent,
            schedule: spec.schedule
          })
          next.automationId = res?.automationId ?? null
        }
      }

      const now = Date.now()
      next.status = 'active'
      next.approvedAt = now
      next.updatedAt = now
      next.lastError = null
      next.revisions = (next.revisions ?? []).map((rev) =>
        rev.version === next.version ? { ...rev, approvedAt: now, targetPath } : rev
      )
    } catch (err) {
      next.status = 'failed'
      next.lastError = errorMessage(err)
      next.updatedAt = Date.now()
    }

    extensions[idx] = next
    cachedExtensions = extensions
    await store.setExtensions(extensions)
    await store.appendAudit({
      source: 'self-extend',
      level: next.status === 'active' ? 'info' : 'error',
      action: 'extension.approve',
      detail: `${next.name} v${next.version} -> ${next.status}${next.lastError ? `: ${next.lastError}` : ''}`
    })
    postPanel('extension.changed', { id: next.id, status: next.status })
    notifyChange('extension.approve')
    return next
  }

  async function rejectExtension({ id, reason = '' }) {
    const extensions = await store.getExtensions()
    const idx = extensions.findIndex((e) => e.id === id)
    if (idx < 0) throw new Error(`Extension not found: ${id}`)
    const next = {
      ...extensions[idx],
      status: 'rejected',
      lastError: reason || null,
      updatedAt: Date.now()
    }
    extensions[idx] = next
    cachedExtensions = extensions
    await store.setExtensions(extensions)
    await store.appendAudit({
      source: 'self-extend',
      action: 'extension.reject',
      detail: `${next.name}${reason ? `: ${reason}` : ''}`
    })
    postPanel('extension.changed', { id: next.id, status: next.status })
    notifyChange('extension.reject')
    return next
  }

  async function rollbackExtension({ id }) {
    const extensions = await store.getExtensions()
    const idx = extensions.findIndex((e) => e.id === id)
    if (idx < 0) throw new Error(`Extension not found: ${id}`)
    const next = await rollbackExtensionOnDisk({ extensionRoot, record: extensions[idx] })
    extensions[idx] = next
    cachedExtensions = extensions
    await store.setExtensions(extensions)
    await store.appendAudit({
      source: 'self-extend',
      action: 'extension.rollback',
      detail: `${next.name} -> v${next.version} (${next.status})`
    })
    postPanel('extension.changed', { id: next.id, status: next.status })
    notifyChange('extension.rollback')
    return next
  }

  async function dispatchTask(input) {
    const prompt = String(input?.prompt ?? '').trim()
    if (!prompt) throw new Error('prompt is required')
    const res = await orchestrator.dispatch({
      mode: input?.mode || 'existing',
      workspaceId: input?.workspaceId,
      projectId: input?.projectId,
      hostId: input?.hostId,
      worktreeName: input?.worktreeName,
      baseBranch: input?.baseBranch,
      agent: input?.agent || settings.defaultAgent || DEFAULT_AGENT,
      prompt,
      open: input?.open !== false
    })
    await store.appendAudit({
      source: 'orchestrator',
      action: 'dispatch',
      detail: `${input?.agent || settings.defaultAgent}: ${truncate(prompt, 90)}`
    })
    notifyChange('dispatch')
    return res
  }

  async function ensureMobileBridgeState(desiredEnabled) {
    if (desiredEnabled) {
      const token = await getOrCreateMobileToken()
      const status = await mobile.start({
        host: settings.mobileBridgeHost || DEFAULT_MOBILE_HOST,
        port: Number(settings.mobileBridgePort) || DEFAULT_MOBILE_PORT,
        token
      })
      postPanel('mobile.changed', { running: status.running, urls: status.urls })
      notifyChange('mobile.start')
      return status
    }
    const status = await mobile.stop()
    postPanel('mobile.changed', { running: status.running, urls: status.urls })
    notifyChange('mobile.stop')
    return status
  }

  async function drainMcpInbox() {
    const items = await store.drainMcpInbox(extensionRoot)
    for (const item of items) {
      try {
        if (item.type === 'idea.add') {
          await addIdea({ ...item, source: 'mcp' })
        } else if (item.type === 'extension.draft') {
          await draftExtension(item)
        }
      } catch (err) {
        log(`MCP inbox item failed: ${errorMessage(err)}`)
      }
    }
  }

  // Initial load
  await loadSettings()
  await refreshRuntime(true)
  if (settings.mobileBridgeEnabled) {
    await ensureMobileBridgeState(true)
  }
  await buildSnapshot(false)

  // Register panel <-> worker RPC handlers
  const handle = (name, fn) => {
    disposables.push(orca.panels.handle(name, fn))
  }

  handle('state.get', async (input) => buildSnapshot(Boolean(input?.refreshRuntime)))
  handle('runtime.doctor', async () => {
    await refreshRuntime(true)
    return cachedDoctor
  })
  handle('chat.get', async () => buildChatState())
  handle('chat.send', async (input) => sendChatMessage(input))
  handle('chat.reset', async () => resetChatSession())
  handle('dshWeb.ensure', async (input) => ensureDshWeb(input))
  handle('profile.start', (input) => startProfile(input))
  handle('profile.stop', (input) => stopProfile(input))
  handle('profile.stopAll', async () => {
    const stopped = await runtime.stopAll()
    await store.appendAudit({
      source: 'orchestrator',
      action: 'profile.stopAll',
      detail: `Stopped ${stopped} host(s)`
    })
    notifyChange('profile.stopAll')
    return { stopped }
  })
  handle('profile.logs', async ({ profile, workspaceId = null, lines = 120 }) => {
    const focused = workspaceId ? null : await orchestrator.readFocusedWorkspace()
    return runtime.readLogs({
      profile,
      workspaceId: workspaceId || focused?.workspaceId || 'global',
      lines
    })
  })
  handle('profile.launchTui', async ({ profile, workspaceId, prompt }) => {
    const res = await orchestrator.launchTui({ workspaceId, profile, prompt })
    await store.appendAudit({
      source: 'orchestrator',
      action: 'profile.launchTui',
      detail: `${profile || 'dsh-tui'} in ${workspaceId}`
    })
    return { terminalId: res?.terminalId ?? '' }
  })

  handle('orchestrator.openWorkspace', ({ workspaceId }) => orchestrator.openWorkspace(workspaceId))
  handle('orchestrator.focusTerminal', ({ terminalId }) => orchestrator.focusTerminal(terminalId))
  handle('orchestrator.openFile', ({ workspaceId, path: filePath }) =>
    orchestrator.openFile(workspaceId, filePath)
  )
  handle('orchestrator.dispatch', (input) => dispatchTask(input))
  handle('orchestrator.resumeSession', (input) => orchestrator.resumeSession(input))

  handle('automation.toggle', async ({ automationId, enabled }) => {
    const res = await orchestrator.toggleAutomation(automationId, enabled)
    notifyChange('automation.toggle')
    return res
  })
  handle('automation.delete', async ({ automationId }) => {
    const res = await orchestrator.deleteAutomation(automationId)
    notifyChange('automation.delete')
    return res
  })

  handle('ideas.add', (input) => addIdea(input))
  handle('ideas.updateStatus', async ({ id, status }) => {
    const ideas = await store.getIdeas()
    const idx = ideas.findIndex((i) => i.id === id)
    if (idx < 0) throw new Error(`Idea not found: ${id}`)
    const next = { ...ideas[idx], status, updatedAt: Date.now() }
    ideas[idx] = next
    await store.setIdeas(ideas)
    notifyChange('ideas.updateStatus')
    return next
  })
  handle('ideas.delete', async ({ id }) => {
    const ideas = await store.getIdeas()
    const next = ideas.filter((i) => i.id !== id)
    await store.setIdeas(next)
    notifyChange('ideas.delete')
    return { deleted: next.length !== ideas.length }
  })
  handle('ideas.toDraft', async ({ id }) => {
    const ideas = await store.getIdeas()
    const idx = ideas.findIndex((i) => i.id === id)
    if (idx < 0) throw new Error(`Idea not found: ${id}`)
    const idea = ideas[idx]
    const record = await draftExtension({
      name: idea.title,
      kind: idea.kind,
      instruction: idea.instruction,
      projectName: idea.projectName,
      projectPath: idea.projectPath,
      sourceIdeaId: idea.id
    })
    ideas[idx] = {
      ...idea,
      status: 'drafted',
      linkedExtensionId: record.id,
      updatedAt: Date.now()
    }
    await store.setIdeas(ideas)
    notifyChange('ideas.toDraft')
    return record
  })

  handle('extensions.draft', (input) => draftExtension(input))
  handle('extensions.approve', (input) => approveExtension(input))
  handle('extensions.reject', (input) => rejectExtension(input))
  handle('extensions.rollback', (input) => rollbackExtension(input))
  handle('extensions.delete', async ({ id }) => {
    const extensions = await store.getExtensions()
    const next = extensions.filter((e) => e.id !== id)
    cachedExtensions = next
    await store.setExtensions(next)
    notifyChange('extensions.delete')
    return { deleted: next.length !== extensions.length }
  })
  handle('extensions.revise', async ({ id, instruction }) => {
    const extensions = await store.getExtensions()
    const idx = extensions.findIndex((e) => e.id === id)
    if (idx < 0) throw new Error(`Extension not found: ${id}`)
    const next = reviseExtensionRecord(extensions[idx], instruction)
    extensions[idx] = next
    cachedExtensions = extensions
    await store.setExtensions(extensions)
    await store.appendAudit({
      source: 'self-extend',
      action: 'extension.revise',
      detail: `${next.name} -> v${next.version}`
    })
    postPanel('extension.changed', { id: next.id, status: next.status })
    notifyChange('extension.revise')
    return next
  })

  handle('mobile.toggle', ({ enabled }) => ensureMobileBridgeState(Boolean(enabled)))
  handle('mobile.rotateToken', async () => {
    const fresh = generatePairingToken()
    try {
      await orca.host.call('secrets.set', { key: SECRET_KEYS.mobileToken, value: fresh })
    } catch {
      // Fall back to in-memory token if OS keyring unavailable
    }
    mobile.rotateToken(fresh)
    await store.appendAudit({
      source: 'mobile',
      action: 'mobile.rotateToken',
      detail: 'Rotated pairing token'
    })
    notifyChange('mobile.rotateToken')
    return mobile.status()
  })
  handle('mobile.getPairingUrl', async () => {
    const st = mobile.status()
    const token = st.running ? mobile.getToken() : null
    const urls = token ? st.urls.map((u) => `${u}/?token=${encodeURIComponent(token)}`) : []
    const mcpUrl = st.running && st.urls[0] ? `${st.urls[0]}/mcp` : null
    return { urls, token, mcpUrl }
  })

  handle('audit.clear', async () => {
    await store.clearAudit()
    notifyChange('audit.clear')
    return { cleared: true }
  })
  handle('locale.set', async ({ locale: nextLocale }) => {
    locale = localeOf(nextLocale)
    await store.setLocale(locale)
    return { locale }
  })

  // Register declared palette commands
  const regCmd = (id, fn) => {
    disposables.push(orca.commands.register(id, fn))
  }
  regCmd('dsh.openChat', async () => {
    const host = await ensureDshWeb({})
    return host.url || (host.lastError ? `Error: ${host.lastError}` : 'Started DSH Web')
  })
  regCmd('dsh.refresh', async () => {
    const snap = await buildSnapshot(true)
    return `Refreshed: ${snap.runtime.profiles.length} profiles, ${snap.agents.length} agents`
  })
  regCmd('dsh.startWeb', async () => {
    const host = await startProfile({ profile: settings.defaultProfile || DEFAULT_PROFILE })
    return host.url || `Started ${settings.defaultProfile}`
  })
  regCmd('dsh.stopProject', async () => {
    const focused = await orchestrator.readFocusedWorkspace()
    const count = await runtime.stopWorkspace(focused?.workspaceId || 'global')
    notifyChange('command.stopProject')
    return `Stopped ${count} host(s)`
  })
  regCmd('dsh.stopAll', async () => {
    const count = await runtime.stopAll()
    notifyChange('command.stopAll')
    return `Stopped ${count} host(s)`
  })
  regCmd('dsh.toggleMobileBridge', async () => {
    const st = await ensureMobileBridgeState(!mobile.status().running)
    return st.running ? `Mobile bridge running on ${st.urls.join(', ')}` : 'Mobile bridge stopped'
  })
  regCmd('dsh.doctor', async () => {
    await refreshRuntime(true)
    notifyChange('command.doctor')
    return cachedDoctor
  })
  regCmd('dsh.exportState', async () => {
    const snap = await buildSnapshot(false)
    const file = await store.writeSharedSnapshot(extensionRoot, snap)
    return { exported: file }
  })

  // Register declared events
  disposables.push(
    orca.events.on('workspace.changed', async () => {
      if (disposed) return
      notifyChange('event.workspace.changed')
    }),
    orca.events.on('workspace.created', async (event) => {
      if (disposed) return
      await store.appendAudit({
        source: 'event',
        action: 'workspace.created',
        detail: `${event.kind}: ${event.branch || event.path}`
      })
      notifyChange('event.workspace.created')
    }),
    orca.events.on('workspace.removed', async (event) => {
      if (disposed) return
      await runtime.stopWorkspace(event.workspaceId)
      await store.appendAudit({
        source: 'event',
        action: 'workspace.removed',
        detail: event.workspaceId
      })
      notifyChange('event.workspace.removed')
    }),
    orca.events.on('agent.status.changed', async (event) => {
      if (disposed) return
      const key = event.terminalId || event.paneKey
      const prev = lastNotifiedAgents.get(key)
      lastNotifiedAgents.set(key, event.state)
      if (
        settings.notifyOnAgentWaiting &&
        (event.state === 'waiting' || event.state === 'blocked') &&
        prev !== event.state
      ) {
        await orchestrator.notify(
          t(locale, 'notifyAgentTitle'),
          `${event.title || 'Agent'} (${event.state})`
        )
      }
      notifyChange('event.agent.status.changed')
    })
  )

  // Register declared lifecycle hooks
  disposables.push(
    ...registerHooks({
      orca,
      store,
      orchestrator,
      getSettings: () => settings,
      getCachedExtensions: () => cachedExtensions,
      getCachedWorkspaces: () => cachedWorkspaces,
      onChanged: notifyChange
    })
  )

  // Background maintenance: drain MCP inbox & auto-stop idle DSH hosts
  pollTimer = setInterval(async () => {
    if (disposed) return
    try {
      await drainMcpInbox()
      if (settings.autoStopSeconds > 0) {
        const stopped = await runtime.stopIdle(settings.autoStopSeconds)
        if (stopped > 0) notifyChange('runtime.autoStop')
      }
    } catch (err) {
      log(`Maintenance tick failed: ${errorMessage(err)}`)
    }
  }, 5000)
  pollTimer.unref?.()

  activeCleanup = async () => {
    disposed = true
    if (pollTimer) {
      clearInterval(pollTimer)
      pollTimer = null
    }
    for (const d of disposables) {
      try {
        d?.dispose?.()
      } catch {
        // Ignore
      }
    }
    await mobile.stop().catch(() => undefined)
    await runtime.stopAll().catch(() => undefined)
  }

  log(`DSH Orchestrator worker activated (dshHome=${dshHome}, extensionRoot=${extensionRoot})`)
}

export async function deactivate() {
  if (activeCleanup) {
    const fn = activeCleanup
    activeCleanup = null
    await fn()
  }
}
