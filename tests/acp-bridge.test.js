import assert from 'node:assert/strict'
import test from 'node:test'
import { buildAcpSnippet, buildMcpSnippet, selectAcpProfile } from '../src/worker/acp-bridge.js'

test('selectAcpProfile honors priority desktop -> dsh-tui -> web -> acp', () => {
  assert.equal(selectAcpProfile([{ name: 'web' }, { name: 'desktop' }]), 'desktop')
  assert.equal(selectAcpProfile([{ name: 'acp' }, { name: 'dsh-tui' }]), 'dsh-tui')
  assert.equal(selectAcpProfile([{ name: 'custom' }]), 'custom')
  assert.equal(selectAcpProfile([]), null)
})

test('buildAcpSnippet and buildMcpSnippet return usable CLI strings', () => {
  assert.equal(
    buildAcpSnippet({ dshBinary: 'dsh', profile: 'desktop' }),
    'dsh --profile desktop --always-approve stdio'
  )
  const mcp = buildMcpSnippet({ pluginRoot: '/opt/my plugin', extensionRoot: '/tmp/dsh orch' })
  assert.match(mcp, /claude mcp add dsh-orchestrator/)
  assert.match(mcp, /"\/opt\/my plugin\/src\/mcp\/server\.js"/)
  assert.match(mcp, /DSH_ORCHESTRATOR_HOME="\/tmp\/dsh orch"/)
})
