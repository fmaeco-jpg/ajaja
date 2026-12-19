import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import activate, { deactivate } from '../src/worker/main.js'

function makeMockOrca(tmpRoot) {
  const storage = new Map()
  const secrets = new Map()
  const commands = new Map()
  const panelHandlers = new Map()
  const events = new Map()
  const hooks = new Map()
  const posts = []
  const logs = []
  const notifications = []

  const settings = {
    dshHome: path.join(tmpRoot, '.dsh'),
    extensionRoot: path.join(tmpRoot, 'orch'),
    mobileBridgeEnabled: false,
    notifyOnExtensionDraft: true,
    notifyOnAgentWaiting: true,
    enableHooks: true
  }

  const host = {
    has: () => true,
    call: async (method, params = {}) => {
      if (method === 'settings.get') return { settings }
      if (method === 'secrets.get') return { value: secrets.get(params.key) ?? null }
      if (method === 'secrets.set') {
        secrets.set(params.key, params.value)
        return { ok: true }
      }
      if (method === 'workspace.readContext') {
        return { workspaceId: 'ws-1', branch: 'main', displayName: 'ajaja', terminals: [] }
      }
      if (method === 'workspace.list') {
        return {
          workspaces: [
            { id: 'ws-1', kind: 'worktree', name: 'ajaja', project: 'ajaja', projectId: 'p-1', path: tmpRoot, branch: 'main', hostId: 'local' }
          ],
          truncated: false
        }
      }
      if (method === 'project.list') {
        return {
          projects: [{ id: 'p-1', name: 'ajaja', kind: 'git', hostId: 'local', path: tmpRoot, hidden: false }],
          truncated: false
        }
      }
      if (method === 'agents.list') return { agents: [] }
      if (method === 'agent.listSessions') return { sessions: [], truncated: false }
      if (method === 'automation.list') return { automations: [], truncated: false }
      if (method === 'automation.create') return { automationId: 'auto-1' }
      if (method === 'notifications.show') {
        notifications.push(params)
        return { delivered: true }
      }
      if (method === 'statusBar.update') return { ok: true }
      if (method === 'agent.launch') return { terminalId: 'term-1' }
      if (method === 'workspace.open') return { opened: true }
      return { ok: true }
    }
  }

  return {
    orca: {
      api: { major: 1, minor: 10 },
      host,
      storage: {
        get: async (k) => (storage.has(k) ? storage.get(k) : null),
        set: async (k, v) => {
          storage.set(k, v)
        },
        delete: async (k) => {
          storage.delete(k)
        }
      },
      commands: {
        register: (id, fn) => {
          commands.set(id, fn)
          return { dispose: () => commands.delete(id) }
        }
      },
      panels: {
        handle: (name, fn) => {
          panelHandlers.set(name, fn)
          return { dispose: () => panelHandlers.delete(name) }
        },
        post: (event, payload) => {
          posts.push({ event, payload })
        }
      },
      events: {
        on: (ev, fn) => {
          events.set(ev, fn)
          return { dispose: () => events.delete(ev) }
        }
      },
      hooks: {
        on: (ev, fn) => {
          hooks.set(ev, fn)
          return { dispose: () => hooks.delete(ev) }
        }
      },
      log: (msg) => logs.push(msg)
    },
    commands,
    panelHandlers,
    events,
    hooks,
    posts,
    notifications
  }
}

test('worker activates, registers all handlers, runs self-extension loop and deactivates cleanly', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-worker-'))
  const manifest = JSON.parse(await fs.readFile('orca-plugin.json', 'utf8'))
  const mock = makeMockOrca(tmp)

  try {
    await activate(mock.orca)

    // Every manifest command, event and hook must be registered
    for (const cmd of manifest.contributes.commands) {
      assert.ok(mock.commands.has(cmd.id), `missing command ${cmd.id}`)
    }
    for (const ev of manifest.contributes.events) {
      assert.ok(mock.events.has(ev.on), `missing event ${ev.on}`)
    }
    for (const hk of manifest.contributes.hooks) {
      assert.ok(mock.hooks.has(hk.event), `missing hook ${hk.event}`)
    }

    // Idea -> Draft -> Approve -> Active -> Revise -> Rollback
    const idea = await mock.panelHandlers.get('ideas.add')({
      title: 'Lint Assistant',
      instruction: 'Check formatting and run tests.',
      kind: 'dsh-plugin'
    })
    const draft = await mock.panelHandlers.get('ideas.toDraft')({ id: idea.id })
    assert.equal(draft.status, 'pending_approval')
    assert.equal(mock.notifications.length, 1)

    const active = await mock.panelHandlers.get('extensions.approve')({ id: draft.id })
    assert.equal(active.status, 'active')
    assert.ok(active.targetPath)

    const revised = await mock.panelHandlers.get('extensions.revise')({
      id: draft.id,
      instruction: 'Also inspect TypeScript types.'
    })
    assert.equal(revised.version, '0.1.1')
    assert.equal(revised.status, 'pending_approval')

    const rolled = await mock.panelHandlers.get('extensions.rollback')({ id: draft.id })
    assert.equal(rolled.status, 'rolled_back')
    assert.equal(rolled.version, '0.1.0')

    // Orchestrator dispatch
    const dispatched = await mock.panelHandlers.get('orchestrator.dispatch')({
      mode: 'existing',
      workspaceId: 'ws-1',
      agent: 'dsh',
      prompt: 'Inspect repository'
    })
    assert.equal(dispatched.terminalId, 'term-1')

    // Mobile bridge start/pairing/stop
    const mobileOn = await mock.panelHandlers.get('mobile.toggle')({ enabled: true })
    assert.equal(mobileOn.running, true)
    const pair = await mock.panelHandlers.get('mobile.getPairingUrl')({})
    assert.ok(pair.urls[0].includes('?token='))
    const mobileOff = await mock.panelHandlers.get('mobile.toggle')({ enabled: false })
    assert.equal(mobileOff.running, false)

    // Snapshot export command
    const snap = await mock.commands.get('dsh.exportState')()
    assert.ok(snap.exported.endsWith('state.json'))
  } finally {
    await deactivate()
    await fs.rm(tmp, { recursive: true, force: true })
  }
})
