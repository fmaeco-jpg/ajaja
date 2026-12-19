#!/usr/bin/env node
// Local / sandbox preview server for DSH Orchestrator's native DeepSeek Harness Chat UI
// and `/dsh/` reverse proxy to the real `dsh --profile web` server.
// Usage: npm run preview   (binds 0.0.0.0:${PORT:-3080})

import {
  createRuntimeManager,
  DSH_NODE_ENGINE_HINT,
  resolveDshHome,
  runDoctor,
  runHeadlessChatTurn,
  scanProfiles
} from '../src/worker/dsh-runtime.js'
import { createMobileServer } from '../src/worker/mobile-server.js'
import { createExtensionDraft } from '../src/worker/self-extend.js'
import { resolveExtensionRoot } from '../src/worker/store.js'
import { makeId } from '../src/shared/util.js'

const PORT = Number(process.env.PORT || 3080)
const HOST = process.env.HOST || '0.0.0.0'
const TOKEN = process.env.DSH_PREVIEW_TOKEN || 'preview-demo-token'
const DSH_BINARY = process.env.DSH_BINARY || 'dsh'

const dshHome = resolveDshHome(process.env.DSH_HOME || '')
const extensionRoot = resolveExtensionRoot(process.env.DSH_ORCHESTRATOR_HOME || '')
const runtime = createRuntimeManager({ extensionRoot, dshBinary: DSH_BINARY })

let doctorResult = await runDoctor({
  dshHome,
  extensionRoot,
  dshBinary: DSH_BINARY,
  mobile: null
})
let scannedProfiles = await scanProfiles(dshHome)

let chatSessionId = null
let chatMessages = []
let chatBusy = false

const ideas = []
const extensions = [
  createExtensionDraft({
    name: 'PR Review Helper',
    kind: 'dsh-plugin',
    instruction: 'Checks pull requests for missing tests and unsafe patterns.',
    projectName: 'ajaja'
  })
]

function getRunningDshWebHost() {
  return runtime.list().find((h) => h.profile === 'web' && h.running && h.url) ?? null
}

function getChatState() {
  const webHost = getRunningDshWebHost()
  return {
    sessionId: chatSessionId,
    messages: chatMessages.slice(-60),
    busy: chatBusy,
    nodeCompatible: Boolean(doctorResult.nodeCompatible),
    requiredNodeRange: DSH_NODE_ENGINE_HINT,
    dshFound: Boolean(doctorResult.binaries?.dsh?.found),
    npxFound: Boolean(doctorResult.binaries?.npx?.found),
    webUrl: webHost?.url ?? null,
    webRunning: Boolean(webHost?.running)
  }
}

async function buildStatus() {
  const profiles = runtime.mergeProfiles(scannedProfiles, 'global')
  return {
    locale: 'de',
    runtime: {
      dshHome,
      extensionRoot,
      platform: process.platform,
      isWindows: process.platform === 'win32',
      binaries: doctorResult.binaries,
      nodeCompatible: Boolean(doctorResult.nodeCompatible),
      requiredNodeRange: DSH_NODE_ENGINE_HINT,
      profiles,
      doctor: doctorResult.doctor
    },
    workspaces: [{ id: 'global', name: process.cwd() }],
    agents: [],
    extensions,
    ideas,
    chat: getChatState(),
    updatedAt: Date.now()
  }
}

const server = createMobileServer({
  getStatus: buildStatus,
  getChatState: async () => getChatState(),
  getDshWebUrl: async () => getRunningDshWebHost()?.url ?? null,
  ensureDshWeb: async () => {
    const host = await runtime.start({
      profile: 'web',
      workspaceId: 'global',
      cwd: process.cwd(),
      allowNpx: false
    })
    server.broadcast('dsh-web')
    return host
  },
  sendChat: async (body) => {
    const prompt = String(body?.prompt ?? '').trim()
    if (!prompt) return getChatState()
    chatMessages.push({
      id: makeId('msg'),
      role: 'user',
      text: prompt,
      sessionId: chatSessionId,
      at: Date.now()
    })
    chatBusy = true
    server.broadcast('chat.start')
    try {
      const res = await runHeadlessChatTurn({
        prompt,
        cwd: process.cwd(),
        sessionId: chatSessionId,
        dshBinary: DSH_BINARY,
        allowNpx: false
      })
      if (res.sessionId) chatSessionId = res.sessionId
      chatMessages.push({
        id: makeId('msg'),
        role: res.ok ? 'assistant' : 'error',
        text: res.ok ? res.answer || '(empty response)' : res.error || 'dsh failed',
        reasoning: res.reasoning || undefined,
        sessionId: chatSessionId,
        at: Date.now()
      })
    } finally {
      chatBusy = false
      server.broadcast('chat.done')
    }
    return getChatState()
  },
  resetChat: async () => {
    chatSessionId = null
    chatMessages = []
    chatBusy = false
    server.broadcast('chat.reset')
    return getChatState()
  },
  addIdea: async (input) => {
    const idea = {
      id: makeId('idea'),
      title: String(input?.title || 'Idea'),
      instruction: String(input?.instruction || ''),
      kind: input?.kind || 'dsh-plugin',
      status: 'open'
    }
    ideas.unshift(idea)
    server.broadcast('idea.add')
    return idea
  },
  draftExtension: async (input) => {
    const draft = createExtensionDraft(input)
    extensions.unshift(draft)
    server.broadcast('extension.draft')
    return draft
  },
  dispatch: async () => ({ ok: true, workspaceId: 'global' }),
  startProfile: async (profile) => {
    const res = await runtime.start({ profile, workspaceId: 'global', cwd: process.cwd() })
    server.broadcast('profile.start')
    return res
  },
  stopProfile: async (profile) => {
    const stopped = await runtime.stop({ profile, workspaceId: 'global' })
    server.broadcast('profile.stop')
    return { stopped }
  },
  approveExtension: async (id) => {
    const ext = extensions.find((e) => e.id === id)
    if (ext) ext.status = 'active'
    server.broadcast('extension.approve')
    return ext
  },
  rejectExtension: async (id) => {
    const ext = extensions.find((e) => e.id === id)
    if (ext) ext.status = 'rejected'
    server.broadcast('extension.reject')
    return ext
  },
  rollbackExtension: async (id) => {
    const ext = extensions.find((e) => e.id === id)
    if (ext) ext.status = 'rolled_back'
    server.broadcast('extension.rollback')
    return ext
  }
})

const status = await server.start({
  host: HOST,
  port: PORT,
  token: TOKEN,
  allowIframe: true,
  previewToken: TOKEN
})

console.log(
  `DSH Orchestrator Chat preview listening on http://${HOST}:${status.port} ` +
    `(dsh=${doctorResult.binaries?.dsh?.found ? 'found' : 'missing'}, ` +
    `node=${process.version}, compatible=${Boolean(doctorResult.nodeCompatible)})`
)

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, async () => {
    await server.stop().catch(() => undefined)
    await runtime.stopAll().catch(() => undefined)
    process.exit(0)
  })
}
