// Shared panel <-> worker IPC contract, declared once for full type checking.
export {}

export type ExtensionKind = 'dsh-plugin' | 'skill' | 'rule' | 'automation' | 'orca-panel'
export type ExtensionStatus =
  | 'draft'
  | 'pending_approval'
  | 'active'
  | 'rejected'
  | 'rolled_back'
  | 'failed'

export interface DshBinaryInfo {
  name: string
  found: boolean
  path: string | null
  version: string | null
}

export interface DshProfileInfo {
  name: string
  dir: string
  configPath: string | null
  plugins: string[]
  providers: string[]
  hasWeb: boolean
  running: boolean
  url: string | null
  pid: number | null
  sessionName: string | null
  mode: 'direct' | 'tmux' | null
  startedAt: number | null
  lastError: string | null
  logPath: string | null
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant' | 'error'
  text: string
  reasoning?: string
  sessionId?: string | null
  at: number
}

export interface ChatState {
  sessionId: string | null
  messages: ChatMessage[]
  busy: boolean
  nodeCompatible: boolean
  requiredNodeRange: string
  dshFound: boolean
  npxFound: boolean
  webUrl: string | null
  webRunning: boolean
}

export interface RuntimeStatus {
  dshHome: string
  extensionRoot: string
  platform: string
  isWindows: boolean
  binaries: {
    dsh: DshBinaryInfo
    npx?: DshBinaryInfo
    dshTui: DshBinaryInfo
    tmux: DshBinaryInfo
    node: DshBinaryInfo
  }
  nodeCompatible?: boolean
  requiredNodeRange?: string
  profiles: DshProfileInfo[]
  acpRecommendedProfile: string | null
  acpSnippet: string
  mcpSnippet: string
  mobile: {
    enabled: boolean
    running: boolean
    host: string
    port: number
    urls: string[]
    tokenPreview: string | null
    error: string | null
  }
  doctor: {
    ok: boolean
    checks: { name: string; status: 'ok' | 'warn' | 'error'; detail: string }[]
    checkedAt: number
  }
}

export interface SafetyFinding {
  severity: 'info' | 'warn' | 'error'
  code: string
  file: string
  message: string
}

export interface ExtensionFile {
  path: string
  content: string
}

export interface ExtensionRevision {
  version: string
  hash: string
  createdAt: number
  approvedAt: number | null
  summary: string
  files: ExtensionFile[]
  targetPath: string | null
}

export interface ExtensionRecord {
  id: string
  name: string
  kind: ExtensionKind
  status: ExtensionStatus
  description: string
  sourceIdeaId: string | null
  projectName: string | null
  projectPath: string | null
  version: string
  hash: string
  files: ExtensionFile[]
  targetPath: string | null
  automationId: string | null
  validation: {
    ok: boolean
    score: number
    findings: SafetyFinding[]
  }
  revisions: ExtensionRevision[]
  createdAt: number
  updatedAt: number
  approvedAt: number | null
  lastError: string | null
}

export interface IdeaRecord {
  id: string
  title: string
  instruction: string
  kind: ExtensionKind
  projectId: string | null
  projectName: string | null
  projectPath: string | null
  source: 'panel' | 'mobile' | 'mcp' | 'hook'
  status: 'open' | 'drafted' | 'dispatched' | 'archived'
  linkedExtensionId: string | null
  createdAt: number
  updatedAt: number
}

export interface AuditEntry {
  id: string
  at: number
  level: 'info' | 'warn' | 'error'
  source: 'worker' | 'hook' | 'event' | 'self-extend' | 'orchestrator' | 'mobile' | 'mcp'
  action: string
  detail: string
}

export interface WorkspaceSummary {
  id: string
  kind: 'worktree' | 'folder'
  name: string
  project: string | null
  projectId: string | null
  path: string
  branch: string | null
  hostId: string | null
  isRemote: boolean
  status: {
    state: string
    unread: boolean
    terminalCount: number
    lastActivityAt: number | null
  } | null
}

export interface ProjectSummary {
  id: string
  name: string
  kind: 'git' | 'folder'
  hostId: string | null
  path: string
  hidden: boolean
}

export interface AgentSummary {
  terminalId: string | null
  title: string | null
  agent: string | null
  state: 'working' | 'blocked' | 'waiting' | 'done'
  stateStartedAt: number
  sessionId: string | null
  taskTitle: string | null
  workspaceId: string | null
}

export interface SessionSummary {
  sessionId: string
  agent: string
  title: string
  workspaceId: string | null
  hostId: string
  branch: string | null
  updatedAt: number
  messageCount: number
  totalTokens: number
  running: boolean
}

export interface AutomationSummary {
  id: string
  name: string
  agent: string
  prompt: string
  projectId: string | null
  hostId: string | null
  workspaceId: string | null
  schedule: string | null
  timezone: string
  enabled: boolean
  nextRunAt: number | null
  lastRunAt: number | null
  createdByThisPlugin: boolean
}

export interface PatternSuggestion {
  id: string
  title: string
  reason: string
  kind: ExtensionKind
  instruction: string
  count: number
}

export interface StateSnapshot {
  locale: 'de' | 'en'
  runtime: RuntimeStatus
  focusedWorkspace: {
    workspaceId: string | null
    branch: string
    displayName: string
    terminals: { id: string; title?: string }[]
  } | null
  workspaces: WorkspaceSummary[]
  projects: ProjectSummary[]
  agents: AgentSummary[]
  sessions: SessionSummary[]
  automations: AutomationSummary[]
  extensions: ExtensionRecord[]
  ideas: IdeaRecord[]
  suggestions: PatternSuggestion[]
  auditLog: AuditEntry[]
  hookStats: Record<string, { count: number; lastAt: number | null; denied: number }>
  chat?: ChatState
  updatedAt: number
}

declare module 'orca' {
  interface PluginRequests {
    'state.get': { input?: { refreshRuntime?: boolean }; output: StateSnapshot }
    'runtime.doctor': { input?: {}; output: RuntimeStatus['doctor'] }
    'chat.get': { input?: {}; output: ChatState }
    'chat.send': {
      input: { prompt: string; workspaceId?: string | null; permissionMode?: string | null }
      output: ChatState
    }
    'chat.reset': { input?: {}; output: ChatState }
    'dshWeb.ensure': { input?: { workspaceId?: string | null }; output: DshProfileInfo }
    'profile.start': {
      input: { profile: string; workspaceId?: string | null; mode?: 'direct' | 'tmux' }
      output: DshProfileInfo
    }
    'profile.stop': {
      input: { profile: string; workspaceId?: string | null }
      output: { stopped: boolean }
    }
    'profile.stopAll': { input?: {}; output: { stopped: number } }
    'profile.logs': {
      input: { profile: string; workspaceId?: string | null; lines?: number }
      output: { lines: string[]; logPath: string | null }
    }
    'profile.launchTui': {
      input: { profile?: string; workspaceId: string; prompt?: string }
      output: { terminalId: string }
    }
    'orchestrator.openWorkspace': { input: { workspaceId: string }; output: { opened: true } }
    'orchestrator.focusTerminal': { input: { terminalId: string }; output: { focused: boolean } }
    'orchestrator.openFile': { input: { workspaceId: string; path: string }; output: { opened: true } }
    'orchestrator.dispatch': {
      input: {
        mode: 'existing' | 'new-worktree'
        workspaceId?: string
        projectId?: string
        hostId?: string
        worktreeName?: string
        baseBranch?: string
        agent?: string
        prompt: string
        open?: boolean
      }
      output: { workspaceId: string; terminalId?: string }
    }
    'orchestrator.resumeSession': {
      input: { workspaceId: string; agent: string; sessionId: string }
      output: { terminalId: string; started: boolean }
    }
    'automation.toggle': {
      input: { automationId: string; enabled: boolean }
      output: { updated: boolean; reason?: string }
    }
    'automation.delete': {
      input: { automationId: string }
      output: { deleted: boolean; reason?: string }
    }
    'ideas.add': {
      input: {
        title: string
        instruction: string
        kind: ExtensionKind
        projectId?: string | null
        projectName?: string | null
        projectPath?: string | null
        source?: 'panel' | 'mobile' | 'mcp' | 'hook'
      }
      output: IdeaRecord
    }
    'ideas.updateStatus': {
      input: { id: string; status: IdeaRecord['status'] }
      output: IdeaRecord
    }
    'ideas.delete': { input: { id: string }; output: { deleted: boolean } }
    'ideas.toDraft': { input: { id: string }; output: ExtensionRecord }
    'extensions.draft': {
      input: {
        name: string
        kind: ExtensionKind
        instruction: string
        description?: string
        projectName?: string | null
        projectPath?: string | null
        schedule?: string
        agent?: string
        sourceIdeaId?: string | null
      }
      output: ExtensionRecord
    }
    'extensions.approve': {
      input: { id: string; installIntoProject?: boolean }
      output: ExtensionRecord
    }
    'extensions.reject': {
      input: { id: string; reason?: string }
      output: ExtensionRecord
    }
    'extensions.rollback': { input: { id: string }; output: ExtensionRecord }
    'extensions.delete': { input: { id: string }; output: { deleted: boolean } }
    'extensions.revise': {
      input: { id: string; instruction: string }
      output: ExtensionRecord
    }
    'mobile.toggle': { input: { enabled: boolean }; output: RuntimeStatus['mobile'] }
    'mobile.rotateToken': { input?: {}; output: RuntimeStatus['mobile'] }
    'mobile.getPairingUrl': {
      input?: {}
      output: { urls: string[]; token: string | null; mcpUrl: string | null }
    }
    'audit.clear': { input?: {}; output: { cleared: true } }
    'locale.set': { input: { locale: string }; output: { locale: 'de' | 'en' } }
  }

  interface PluginPanelEvents {
    'state.updated': { reason: string; updatedAt: number }
    'extension.changed': { id: string; status: ExtensionStatus }
    'idea.added': { id: string; title: string }
    'mobile.changed': { running: boolean; urls: string[] }
  }
}
