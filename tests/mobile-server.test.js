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

    // HEAD / and /favicon.ico return clean non-401 responses for browser previews
    const headRes = await fetch(`${base}/`, { method: 'HEAD' })
    assert.equal(headRes.status, 200)
    const favRes = await fetch(`${base}/favicon.ico`)
    assert.equal(favRes.status, 204)
  } finally {
    await srv.stop()
  }
})

test('mobile server reverse-proxies /dsh/ to running native dsh web server and supports allowIframe', async () => {
  const http = await import('node:http')
  const upstream = http.createServer((req, res) => {
    res.writeHead(200, {
      'content-type': 'application/json',
      'set-cookie': 'dsh_sess=abc; HttpOnly; Path=/'
    })
    res.end(JSON.stringify({ upstreamPath: req.url }))
  })
  await new Promise((r) => upstream.listen(0, '127.0.0.1', r))
  const upPort = upstream.address().port

  const srv = createMobileServer({
    getStatus: async () => ({ runtime: { profiles: [] }, extensions: [], ideas: [], agents: [] }),
    getDshWebUrl: async () => `http://127.0.0.1:${upPort}/?token=demo`,
    getChatState: async () => ({ sessionId: 's-1', messages: [], busy: false, dshFound: true, webRunning: true, webUrl: `http://127.0.0.1:${upPort}` }),
    sendChat: async ({ prompt }) => ({ sessionId: 's-1', messages: [{ id: '1', role: 'user', text: prompt }], busy: false }),
    resetChat: async () => ({ sessionId: null, messages: [], busy: false }),
    addIdea: async (x) => x,
    draftExtension: async (x) => x,
    dispatch: async (x) => x,
    startProfile: async (p) => ({ name: p, running: true }),
    stopProfile: async () => ({ stopped: true }),
    approveExtension: async (id) => ({ id }),
    rejectExtension: async (id) => ({ id }),
    rollbackExtension: async (id) => ({ id })
  })

  const status = await srv.start({ host: '127.0.0.1', port: 0, token: 'tok-xyz', allowIframe: true })
  const base = status.urls[0]
  try {
    const htmlRes = await fetch(`${base}/`)
    const csp = htmlRes.headers.get('content-security-policy') || ''
    assert.ok(!csp.includes("frame-ancestors 'none'"))

    const proxyRes = await fetch(`${base}/dsh/api/ping`)
    assert.equal(proxyRes.status, 200)
    const setCookie = proxyRes.headers.get('set-cookie') || ''
    assert.match(setCookie, /Path=\/dsh\//i)
    const proxied = await proxyRes.json()
    assert.equal(proxied.upstreamPath, '/api/ping')

    const chatRes = await fetch(`${base}/api/chat/send`, {
      method: 'POST',
      headers: { authorization: 'Bearer tok-xyz', 'content-type': 'application/json' },
      body: JSON.stringify({ prompt: 'Hi DSH' })
    })
    assert.equal(chatRes.status, 200)
    const chatBody = await chatRes.json()
    assert.equal(chatBody.messages[0].text, 'Hi DSH')
  } finally {
    await srv.stop()
    await new Promise((r) => upstream.close(r))
  }
})
