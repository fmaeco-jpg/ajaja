import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildActiveRulesHeader,
  derivePatternSuggestions,
  registerHooks
} from '../src/worker/hooks.js'
import { isLocalDesktopWorkspace } from '../src/shared/util.js'

test('isLocalDesktopWorkspace blocks SSH, runtime and WSL paths', () => {
  assert.equal(isLocalDesktopWorkspace({ hostId: 'local', path: '/home/u/repo' }), true)
  assert.equal(isLocalDesktopWorkspace({ hostId: null, path: 'C:\\repo' }), true)
  assert.equal(isLocalDesktopWorkspace({ hostId: 'ssh:prod', path: '/srv/repo' }), false)
  assert.equal(isLocalDesktopWorkspace({ hostId: 'runtime:wsl', path: '/home/u/repo' }), false)
  assert.equal(
    isLocalDesktopWorkspace({ hostId: 'local', path: '\\\\wsl.localhost\\Ubuntu\\home\\u' }),
    false
  )
  assert.equal(isLocalDesktopWorkspace({ hostId: 'local', path: '//wsl$/Ubuntu/repo' }), false)
})

test('derivePatternSuggestions suggests skills and rules from repeated observations', () => {
  const out = derivePatternSuggestions({
    'tool:bash': 5,
    'tool:read_file': 2,
    'save:dsh-config': 4
  })
  assert.equal(out.length, 2)
  assert.equal(out[0].kind, 'skill')
  assert.equal(out[1].kind, 'rule')
})

test('buildActiveRulesHeader includes only active rule extensions', () => {
  const header = buildActiveRulesHeader([
    { kind: 'rule', status: 'active', name: 'Tests', description: 'Run npm test' },
    { kind: 'rule', status: 'pending_approval', name: 'Pending', description: 'Skip me' },
    { kind: 'skill', status: 'active', name: 'Skill', description: 'Skip me' }
  ])
  assert.match(header, /Tests: Run npm test/)
  assert.doesNotMatch(header, /Pending/)
  assert.doesNotMatch(header, /Skill/)
})

test('registerHooks skips env injection for remote/WSL workspaces and injects for local', async () => {
  const handlers = new Map()
  const audits = []
  const stats = []
  const orca = {
    hooks: {
      on(event, fn) {
        handlers.set(event, fn)
        return { dispose() {} }
      }
    }
  }
  const store = {
    recordHookStat: async (ev) => stats.push(ev),
    appendAudit: async (entry) => audits.push(entry),
    bumpPatternCount: async () => 1
  }
  registerHooks({
    orca,
    store,
    orchestrator: {},
    getSettings: () => ({ enableHooks: true, injectContextHook: true }),
    getCachedExtensions: () => [
      { kind: 'rule', status: 'active', name: 'Strict', description: 'Keep diffs clean' }
    ],
    getCachedWorkspaces: () => [
      { id: 'ws-local', hostId: 'local', path: '/home/u/app' },
      { id: 'ws-ssh', hostId: 'ssh:box', path: '/srv/app' }
    ],
    onChanged: () => {}
  })

  const localRes = await handlers.get('agent.launch.before')(
    { agent: 'dsh', workspaceId: 'ws-local', env: {} },
    (e) => e
  )
  assert.equal(localRes.env.DSH_ORCHESTRATOR_ACTIVE, '1')

  const remoteRes = await handlers.get('agent.launch.before')(
    { agent: 'dsh', workspaceId: 'ws-ssh', env: {} },
    (e) => e
  )
  assert.equal(remoteRes.env.DSH_ORCHESTRATOR_ACTIVE, undefined)

  const promptRes = await handlers.get('agent.prompt.before')(
    { prompt: 'Fix tests' },
    (e) => e
  )
  assert.match(promptRes.prompt, /\[DSH Active Rules\]/)
  assert.ok(stats.includes('agent.launch.before'))
  assert.ok(audits.some((a) => a.detail.includes('remote/WSL')))
})
