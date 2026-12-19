// Shared constants, enums and limits for DSH Orchestrator.

export const PLUGIN_ID = 'dsh-orchestrator'
export const DEFAULT_MOBILE_PORT = 47831
export const DEFAULT_MOBILE_HOST = '127.0.0.1'
export const DEFAULT_DSH_BINARY = 'dsh'
export const DEFAULT_PROFILE = 'web'
export const DEFAULT_AGENT = 'dsh'
export const MAX_AUDIT_ENTRIES = 120
export const MAX_LOG_LINES = 400
export const MAX_EXTENSION_REVISIONS = 20

export const EXTENSION_KINDS = [
  'dsh-plugin',
  'skill',
  'rule',
  'automation',
  'orca-panel'
]

export const EXTENSION_STATUSES = [
  'draft',
  'pending_approval',
  'active',
  'rejected',
  'rolled_back',
  'failed'
]

export const ACP_PROFILE_PRIORITY = ['desktop', 'dsh-tui', 'web', 'acp']

export const STORAGE_KEYS = {
  ideas: 'ideas',
  extensions: 'extensions',
  auditLog: 'auditLog',
  hookStats: 'hookStats',
  locale: 'locale',
  servers: 'servers',
  patternCounts: 'patternCounts'
}

export const SECRET_KEYS = {
  mobileToken: 'mobileBridgeToken'
}

export const RESUMABLE_AGENTS = new Set([
  'claude',
  'codebuddy',
  'codex',
  'qoder',
  'qoder-cn',
  'qwen-code',
  'gemini',
  'antigravity',
  'opencode',
  'opencode2',
  'pi',
  'mimo-code',
  'droid',
  'grok',
  'devin',
  'omp',
  'prime-agent',
  'copilot',
  'cursor',
  'kimi',
  'muse',
  'zcode',
  'dsh',
  'jcode',
  'kiro',
  'hermes'
])
