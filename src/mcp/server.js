#!/usr/bin/env node
// Standalone zero-dependency stdio JSON-RPC 2.0 MCP server for DSH Orchestrator.
// Reads shared snapshot at $DSH_ORCHESTRATOR_HOME/state.json and writes proposals into mcp-inbox/
// so Claude Code, Codex, DSH or mobile-reachable Orca Bots can propose ideas & self-extensions safely.

import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import readline from 'node:readline'
import { fileURLToPath } from 'node:url'
import { EXTENSION_KINDS } from '../shared/constants.js'
import { makeId } from '../shared/util.js'

const PROTOCOL_VERSION = '2025-03-26'

export function resolveRoot() {
  if (process.env.DSH_ORCHESTRATOR_HOME?.trim()) {
    return path.resolve(process.env.DSH_ORCHESTRATOR_HOME.trim())
  }
  return path.join(os.homedir(), '.dsh-orchestrator')
}

async function readSnapshot(root) {
  try {
    const raw = await fs.readFile(path.join(root, 'state.json'), 'utf8')
    return JSON.parse(raw)
  } catch {
    return {
      runtime: { profiles: [] },
      agents: [],
      workspaces: [],
      ideas: [],
      extensions: [],
      auditLog: []
    }
  }
}

async function writeInboxItem(root, payload) {
  const inboxDir = path.join(root, 'mcp-inbox')
  await fs.mkdir(inboxDir, { recursive: true })
  const file = path.join(inboxDir, `${Date.now()}-${makeId('mcp')}.json`)
  await fs.writeFile(file, JSON.stringify({ ...payload, createdAt: Date.now() }, null, 2), 'utf8')
  return file
}

export const MCP_TOOLS = [
  {
    name: 'dsh_status',
    description: 'Read current DSH Orchestrator runtime status, active agents and pending approvals.',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'dsh_list_profiles',
    description: 'List discovered DeepSeek Harness profiles and running status.',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'dsh_list_extensions',
    description: 'List self-extension drafts and active extensions.',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'dsh_list_ideas',
    description: 'List ideas and instructions in the DSH Orchestrator inbox.',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'dsh_add_idea',
    description: 'Queue a new idea or workflow instruction into the DSH Orchestrator inbox.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        instruction: { type: 'string' },
        kind: { type: 'string', enum: EXTENSION_KINDS }
      },
      required: ['title', 'instruction']
    }
  },
  {
    name: 'dsh_draft_extension',
    description: 'Propose a self-extension draft (approval-gated — never activates automatically).',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        kind: { type: 'string', enum: EXTENSION_KINDS },
        instruction: { type: 'string' },
        schedule: { type: 'string' }
      },
      required: ['name', 'kind', 'instruction']
    }
  }
]

/**
 * Handles one JSON-RPC 2.0 MCP message and returns a response object (or null for notifications).
 * @param {any} msg
 * @param {string} [root]
 */
export async function handleJsonRpcMessage(msg, root = resolveRoot()) {
  if (!msg || typeof msg !== 'object') {
    return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } }
  }
  const { id, method, params = {} } = msg
  if (id === undefined) return null // Notification

  if (method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: { name: 'dsh-orchestrator-mcp', version: '0.1.0' }
      }
    }
  }

  if (method === 'ping') {
    return { jsonrpc: '2.0', id, result: {} }
  }

  if (method === 'tools/list') {
    return { jsonrpc: '2.0', id, result: { tools: MCP_TOOLS } }
  }

  if (method === 'tools/call') {
    const snap = await readSnapshot(root)
    const name = params?.name
    const args = params?.arguments ?? {}
    try {
      let data
      if (name === 'dsh_status') {
        data = {
          updatedAt: snap.updatedAt ?? null,
          profiles: snap.runtime?.profiles?.length ?? 0,
          agents: snap.agents?.length ?? 0,
          pendingApprovals: (snap.extensions ?? []).filter(
            (e) => e.status === 'pending_approval' || e.status === 'draft'
          ).length,
          activeExtensions: (snap.extensions ?? []).filter((e) => e.status === 'active').length,
          ideas: snap.ideas?.length ?? 0
        }
      } else if (name === 'dsh_list_profiles') {
        data = snap.runtime?.profiles ?? []
      } else if (name === 'dsh_list_extensions') {
        data = snap.extensions ?? []
      } else if (name === 'dsh_list_ideas') {
        data = snap.ideas ?? []
      } else if (name === 'dsh_add_idea') {
        if (!args.title || !args.instruction) throw new Error('title and instruction are required')
        const kind = EXTENSION_KINDS.includes(args.kind) ? args.kind : 'dsh-plugin'
        const queued = await writeInboxItem(root, {
          type: 'idea.add',
          title: String(args.title),
          instruction: String(args.instruction),
          kind,
          source: 'mcp'
        })
        data = { queued: true, file: path.basename(queued), kind }
      } else if (name === 'dsh_draft_extension') {
        if (!args.name || !args.kind || !args.instruction) {
          throw new Error('name, kind and instruction are required')
        }
        if (!EXTENSION_KINDS.includes(args.kind)) {
          throw new Error(`Invalid extension kind: ${args.kind}`)
        }
        const queued = await writeInboxItem(root, {
          type: 'extension.draft',
          name: String(args.name),
          kind: args.kind,
          instruction: String(args.instruction),
          schedule: args.schedule ? String(args.schedule) : undefined,
          source: 'mcp'
        })
        data = { queued: true, approvalRequired: true, file: path.basename(queued) }
      } else {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            isError: true,
            content: [{ type: 'text', text: `Unknown tool: ${name}` }]
          }
        }
      }
      return {
        jsonrpc: '2.0',
        id,
        result: { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] }
      }
    } catch (err) {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          isError: true,
          content: [{ type: 'text', text: err instanceof Error ? err.message : String(err) }]
        }
      }
    }
  }

  return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity })
  rl.on('line', async (line) => {
    const trimmed = line.trim()
    if (!trimmed) return
    let parsed
    try {
      parsed = JSON.parse(trimmed)
    } catch {
      process.stdout.write(
        JSON.stringify({
          jsonrpc: '2.0',
          id: null,
          error: { code: -32700, message: 'Parse error' }
        }) + '\n'
      )
      return
    }
    const resp = await handleJsonRpcMessage(parsed)
    if (resp) process.stdout.write(JSON.stringify(resp) + '\n')
  })
}
