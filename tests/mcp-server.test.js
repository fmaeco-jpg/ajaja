import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { handleJsonRpcMessage } from '../src/mcp/server.js'

test('MCP stdio handler responds to initialize, tools/list and queues ideas/drafts', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-mcp-'))
  try {
    await fs.writeFile(
      path.join(tmp, 'state.json'),
      JSON.stringify({
        updatedAt: 123,
        runtime: { profiles: [{ name: 'web', running: true }] },
        agents: [{ state: 'working' }],
        extensions: [{ id: 'e1', status: 'pending_approval' }],
        ideas: []
      }),
      'utf8'
    )

    const init = await handleJsonRpcMessage({ jsonrpc: '2.0', id: 1, method: 'initialize' }, tmp)
    assert.equal(init.result.serverInfo.name, 'dsh-orchestrator-mcp')

    const list = await handleJsonRpcMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, tmp)
    assert.ok(list.result.tools.some((t) => t.name === 'dsh_draft_extension'))

    const status = await handleJsonRpcMessage(
      { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'dsh_status', arguments: {} } },
      tmp
    )
    const parsed = JSON.parse(status.result.content[0].text)
    assert.equal(parsed.profiles, 1)
    assert.equal(parsed.pendingApprovals, 1)

    const add = await handleJsonRpcMessage(
      {
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: {
          name: 'dsh_draft_extension',
          arguments: {
            name: 'PR Helper',
            kind: 'skill',
            instruction: 'Summarize PR risks cleanly.'
          }
        }
      },
      tmp
    )
    const addParsed = JSON.parse(add.result.content[0].text)
    assert.equal(addParsed.queued, true)
    assert.equal(addParsed.approvalRequired, true)

    const inboxFiles = await fs.readdir(path.join(tmp, 'mcp-inbox'))
    assert.equal(inboxFiles.length, 1)
  } finally {
    await fs.rm(tmp, { recursive: true, force: true })
  }
})
