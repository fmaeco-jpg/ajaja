// ACP bridge & MCP configuration helpers (inspired by SilasZ0411/orca-dsh-bridge, zero-invasive).

import path from 'node:path'
import { ACP_PROFILE_PRIORITY } from '../shared/constants.js'

/**
 * Picks the best available DSH profile for Orca Native Chat (ACP) integration.
 * Priority: `desktop -> dsh-tui -> web -> acp -> first profile`.
 * @param {{ name: string }[]} profiles
 */
export function selectAcpProfile(profiles) {
  if (!Array.isArray(profiles) || profiles.length === 0) return null
  const names = new Set(profiles.map((p) => p.name))
  for (const candidate of ACP_PROFILE_PRIORITY) {
    if (names.has(candidate)) return candidate
  }
  return profiles[0].name
}

/**
 * Generates a ready-to-copy command snippet to launch DSH in ACP stdio mode with stderr-safe profile selection.
 * @param {{ dshBinary?: string; profile?: string | null }} opts
 */
export function buildAcpSnippet({ dshBinary = 'dsh', profile = null } = {}) {
  const chosen = profile || 'acp'
  return `${dshBinary} --profile ${chosen} --always-approve stdio`
}

/**
 * Generates the MCP registration snippet pointing agents/bots at our standalone stdio MCP server.
 * @param {{ pluginRoot?: string | null; extensionRoot: string }} opts
 */
export function buildMcpSnippet({ pluginRoot, extensionRoot }) {
  const serverPath = pluginRoot
    ? path.join(pluginRoot, 'src', 'mcp', 'server.js')
    : '<plugin-dir>/src/mcp/server.js'
  const safePath = serverPath.includes(' ') ? `"${serverPath}"` : serverPath
  const envArg = extensionRoot.includes(' ') ? `"${extensionRoot}"` : extensionRoot
  return `claude mcp add dsh-orchestrator -e DSH_ORCHESTRATOR_HOME=${envArg} -- node ${safePath}`
}
