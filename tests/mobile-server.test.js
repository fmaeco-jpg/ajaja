import assert from 'node:assert/strict'
import test from 'node:test'
import { createMobileServer, verifyToken } from '../src/worker/mobile-server.js'

test('verifyToken performs exact constant-time match', () => {
  assert.equal(verifyToken('secret-123', 'secret-123'), true)
  assert.equal(verifyToken('secret-124', 'secret-123'), false)
  assert.equal(verifyToken('short', 'secret-123'), false)
  assert.equal(verifyToken(undefined, 'secret-123'), false)
})

test('mobile server enforces Bearer auth, serves HTML, REST and MCP JSON-RPC', async () => {
  const ideas = []
  const srv = createMobileServer({
    getStatus: async () => ({
      runtime: { profiles: [] },
      agents: [],
      workspaces: [],
      extensions: [],
      ideas
    }),
    addIdea: async (input) => {
      const idea = { id: 'i-1', ...input }
      ideas.push(idea)
      return idea
    },
    draftExtension: async (input) => ({ id: 'ext-1', status: 'pending_approval', ...input }),
    dispatch: async (input) => ({ ok: true, ...input }),
    startProfile: async (profile) => ({ name: profile, running: true }),
    stopProfile: async (profile) => ({ stopped: Boolean(profile) }),
    approveExtension: async (id) => ({ id, status: 'active' }),
    rejectExtension: async (id) => ({ id, status: 'rejected' }),
    rollbackExtension: async (id) => ({ id, status: 'rolled_back' })
  })

  const status = await srv.start({ host: '127.0.0.1', port: 0, token: 'test-token-abcdef' })
  const base = status.urls[0]
  try {
    // Public mobile HTML shell
    const htmlRes = await fetch(`${base}/`)
    assert.equal(htmlRes.status, 200)
    assert.match(await htmlRes.text(), /DSH Orchestrator/)

    // Unauthenticated API blocked
    const unauth = await fetch(`${base}/api/status`)
    assert.equal(unauth.status, 401)

    // Authenticated status & idea creation
    const authHeaders = {
      authorization: 'Bearer test-token-abcdef',
      'content-type': 'application/json'
    }
    const ideaRes = await fetch(`${base}/api/ideas`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ title: 'Phone Idea', instruction: 'Build a lint rule', kind: 'rule' })
    })
    assert.equal(ideaRes.status, 201)

    const statusRes = await fetch(`${base}/api/status`, { headers: authHeaders })
    assert.equal(statusRes.status, 200)
    const body = await statusRes.json()
    assert.equal(body.ideas.length, 1)

    // Streamable HTTP MCP call
    const mcpRes = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'dsh_status', arguments: {} }
      })
    })
    assert.equal(mcpRes.status, 200)
    const mcpBody = await mcpRes.json()
    assert.equal(mcpBody.id, 1)
    assert.match(mcpBody.result.content[0].text, /Phone Idea/)
  } finally {
    await srv.stop()
  }
})
