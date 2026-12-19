// Orca Host API wrapper for orchestration across workspaces, projects, agents, sessions & automations.

import { DEFAULT_AGENT, RESUMABLE_AGENTS } from '../shared/constants.js'
import { isLocalDesktopWorkspace } from '../shared/util.js'

/**
 * Safely calls an Orca host method only when `orca.host.has` reports it available.
 * @param {any} orca
 * @param {string} method
 * @param {Record<string, any>} [params]
 */
async function safeCall(orca, method, params = {}) {
  if (typeof orca.host?.has === 'function' && !orca.host.has(method)) {
    return null
  }
  return orca.host.call(method, params)
}

export function createOrchestrator(orca) {
  return {
    async readFocusedWorkspace() {
      try {
        const ctx = await safeCall(orca, 'workspace.readContext', {})
        if (!ctx) return null
        return {
          workspaceId: ctx.workspaceId ?? null,
          branch: ctx.branch ?? '',
          displayName: ctx.displayName ?? '',
          terminals: Array.isArray(ctx.terminals) ? ctx.terminals : []
        }
      } catch {
        return null
      }
    },

    async listWorkspaces() {
      try {
        const res = await safeCall(orca, 'workspace.list', { includeStatus: true })
        const list = Array.isArray(res?.workspaces) ? res.workspaces : []
        return list.map((w) => ({
          id: w.id,
          kind: w.kind ?? 'worktree',
          name: w.name ?? w.id,
          project: w.project ?? null,
          projectId: w.projectId ?? null,
          path: w.path ?? '',
          branch: w.branch ?? null,
          hostId: w.hostId ?? null,
          isRemote: !isLocalDesktopWorkspace(w),
          status: w.status ?? null
        }))
      } catch {
        return []
      }
    },

    async listProjects() {
      try {
        const res = await safeCall(orca, 'project.list', {})
        const list = Array.isArray(res?.projects) ? res.projects : []
        return list.map((p) => ({
          id: p.id,
          name: p.name ?? p.id,
          kind: p.kind ?? 'git',
          hostId: p.hostId ?? null,
          path: p.path ?? '',
          hidden: Boolean(p.hidden)
        }))
      } catch {
        return []
      }
    },

    async listAgents(workspaceId = undefined) {
      try {
        const params = workspaceId ? { workspaceId } : {}
        const res = await safeCall(orca, 'agents.list', params)
        const list = Array.isArray(res?.agents) ? res.agents : []
        return list.map((a) => ({
          terminalId: a.terminalId ?? null,
          title: a.title ?? null,
          agent: a.agent ?? null,
          state: a.state ?? 'waiting',
          stateStartedAt: a.stateStartedAt ?? Date.now(),
          sessionId: a.sessionId ?? null,
          taskTitle: a.task?.title ?? null,
          workspaceId: workspaceId ?? null
        }))
      } catch {
        return []
      }
    },

    async listSessions(limit = 15) {
      try {
        const res = await safeCall(orca, 'agent.listSessions', { limit })
        const list = Array.isArray(res?.sessions) ? res.sessions : []
        return list.map((s) => ({
          sessionId: s.sessionId,
          agent: s.agent,
          title: s.title ?? s.sessionId,
          workspaceId: s.workspaceId ?? null,
          hostId: s.hostId ?? 'local',
          branch: s.branch ?? null,
          updatedAt: s.updatedAt ?? 0,
          messageCount: s.messageCount ?? 0,
          totalTokens: s.totalTokens ?? 0,
          running: Boolean(s.running)
        }))
      } catch {
        return []
      }
    },

    async listAutomations() {
      try {
        const res = await safeCall(orca, 'automation.list', {})
        const list = Array.isArray(res?.automations) ? res.automations : []
        return list.map((a) => ({
          id: a.id,
          name: a.name ?? a.id,
          agent: a.agent ?? DEFAULT_AGENT,
          prompt: a.prompt ?? '',
          projectId: a.projectId ?? null,
          hostId: a.hostId ?? null,
          workspaceId: a.workspaceId ?? null,
          schedule: a.schedule ?? null,
          timezone: a.timezone ?? 'UTC',
          enabled: Boolean(a.enabled),
          nextRunAt: a.nextRunAt ?? null,
          lastRunAt: a.lastRunAt ?? null,
          createdByThisPlugin: Boolean(a.createdByThisPlugin)
        }))
      } catch {
        return []
      }
    },

    async openWorkspace(workspaceId) {
      return orca.host.call('workspace.open', { workspaceId })
    },

    async focusTerminal(terminalId) {
      return orca.host.call('terminal.focus', { terminalId })
    },

    async openFile(workspaceId, filePath) {
      return orca.host.call('editor.open', { workspaceId, path: filePath })
    },

    async dispatch({
      mode = 'existing',
      workspaceId,
      projectId,
      hostId,
      worktreeName,
      baseBranch,
      agent = DEFAULT_AGENT,
      prompt,
      open = true
    }) {
      if (mode === 'new-worktree') {
        if (!projectId) throw new Error('projectId is required when creating a new worktree.')
        const params = {
          projectId,
          agent,
          prompt,
          open: Boolean(open)
        }
        if (hostId) params.hostId = hostId
        if (worktreeName) params.name = worktreeName
        if (baseBranch) params.baseBranch = baseBranch
        return orca.host.call('workspace.create', params)
      }
      if (!workspaceId) throw new Error('workspaceId is required for existing-workspace dispatch.')
      const launched = await orca.host.call('agent.launch', {
        workspaceId,
        agent,
        prompt
      })
      if (open) {
        try {
          await orca.host.call('workspace.open', { workspaceId })
        } catch {
          // Non-fatal on headless/serve clients
        }
      }
      return { workspaceId, terminalId: launched?.terminalId }
    },

    async launchTui({ workspaceId, profile, prompt }) {
      const command = profile ? `dsh --profile ${profile}` : 'dsh-tui'
      if (prompt) {
        return orca.host.call('agent.launch', {
          workspaceId,
          agent: 'dsh',
          prompt
        })
      }
      return orca.host.call('terminal.create', {
        workspaceId,
        title: profile ? `DSH (${profile})` : 'DSH TUI',
        command
      })
    },

    async resumeSession({ workspaceId, agent, sessionId }) {
      const safeAgent = RESUMABLE_AGENTS.has(agent) ? agent : 'dsh'
      return orca.host.call('agent.resume', {
        workspaceId,
        agent: safeAgent,
        sessionId
      })
    },

    async createAutomation({ name, prompt, agent, projectId, hostId, workspaceId, schedule }) {
      const params = {
        name,
        prompt,
        agent: agent || DEFAULT_AGENT,
        schedule,
        enabled: true
      }
      if (projectId) params.projectId = projectId
      if (hostId) params.hostId = hostId
      if (workspaceId) params.workspaceId = workspaceId
      return orca.host.call('automation.create', params)
    },

    async toggleAutomation(automationId, enabled) {
      return orca.host.call('automation.update', { automationId, enabled: Boolean(enabled) })
    },

    async deleteAutomation(automationId) {
      return orca.host.call('automation.delete', { automationId })
    },

    async updateStatusBar({ text, tone = 'neutral', tooltip }) {
      try {
        await safeCall(orca, 'statusBar.update', {
          id: 'dsh-status',
          text,
          icon: 'bot',
          tone,
          tooltip
        })
      } catch {
        // Ignore on headless/older clients
      }
    },

    async notify(title, body) {
      try {
        await safeCall(orca, 'notifications.show', { title, body })
      } catch {
        // Ignore if notifications unavailable
      }
    }
  }
}
