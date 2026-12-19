// Fast, fail-safe Orca lifecycle hook handlers and self-extension pattern suggestions.

import { isLocalDesktopWorkspace, truncate } from '../shared/util.js'

/**
 * Formats approved active rule extensions into a concise prompt header.
 * @param {{ kind: string; status: string; name: string; description: string }[]} extensions
 */
export function buildActiveRulesHeader(extensions) {
  const activeRules = (extensions ?? []).filter((e) => e.kind === 'rule' && e.status === 'active')
  if (activeRules.length === 0) return null
  const lines = activeRules
    .slice(0, 8)
    .map((r) => `- ${r.name}: ${truncate(r.description, 120)}`)
  return `[DSH Active Rules]\n${lines.join('\n')}\n[/DSH Active Rules]\n\n`
}

/**
 * Generates actionable self-extension suggestions based on observed tool/workflow patterns.
 * @param {Record<string, number>} patternCounts
 */
export function derivePatternSuggestions(patternCounts = {}) {
  const suggestions = []
  for (const [key, rawCount] of Object.entries(patternCounts)) {
    const count = Number(rawCount ?? 0)
    if (count < 3) continue
    if (key.startsWith('tool:')) {
      const toolName = key.slice(5)
      suggestions.push({
        id: `suggest-${key}`,
        title: `Skill for "${toolName}"`,
        reason: `Observed ${count} calls to ${toolName} across agent sessions.`,
        kind: 'skill',
        instruction: `Create a reusable Agent Skill (SKILL.md) with best-practice guidelines, verification steps and common guardrails for the "${toolName}" tool workflow.`,
        count
      })
    } else if (key === 'save:dsh-config') {
      suggestions.push({
        id: 'suggest-save-dsh',
        title: 'DSH Config Validation Rule',
        reason: `Detected ${count} edits to DSH/Cordis configuration files.`,
        kind: 'rule',
        instruction:
          'Add a project rule requiring JSON/YAML validation and backup notes whenever DSH or Cordis plugin configuration files are changed.',
        count
      })
    }
  }
  return suggestions.sort((a, b) => b.count - a.count).slice(0, 6)
}

/**
 * Registers all declared Orca lifecycle hooks cleanly.
 * Note: Per Orca docs, hooks time out after 2 s, so handlers never block on slow network/IO.
 */
export function registerHooks({
  orca,
  store,
  orchestrator,
  getSettings,
  getCachedExtensions,
  getCachedWorkspaces,
  onChanged
}) {
  if (!orca.hooks?.on) return []
  const disposables = []

  // 1. Observe newly created workspaces
  disposables.push(
    orca.hooks.on('workspace.create.after', async (event) => {
      const settings = getSettings()
      if (!settings.enableHooks) return
      await store.recordHookStat('workspace.create.after')
      await store.appendAudit({
        source: 'hook',
        action: 'workspace.create.after',
        detail: `${event.kind}: ${event.branch || event.path}`
      })
      onChanged('hook.workspace.create.after')
    })
  )

  // 2. Inject DSH_ORCHESTRATOR_HOME only on verified LOCAL non-WSL launches!
  disposables.push(
    orca.hooks.on('agent.launch.before', async (event, next) => {
      const settings = getSettings()
      if (!settings.enableHooks) return next(event)
      await store.recordHookStat('agent.launch.before')

      if (!event.workspaceId) {
        return next(event)
      }
      const workspaces = getCachedWorkspaces()
      const ws = workspaces.find((w) => w.id === event.workspaceId)
      // Strict Orca guard: do NOT inject desktop env/paths on SSH, runtime or WSL launches
      if (!isLocalDesktopWorkspace(ws)) {
        await store.appendAudit({
          source: 'hook',
          action: 'agent.launch.before',
          detail: `Skipped env injection for remote/WSL workspace (${event.agent})`
        })
        return next(event)
      }

      const env = {
        ...(event.env ?? {}),
        DSH_ORCHESTRATOR_ACTIVE: '1'
      }
      return next({ ...event, env })
    })
  )

  // 3. Optionally prepend active approved rules to orchestrated prompts
  disposables.push(
    orca.hooks.on('agent.prompt.before', async (event, next) => {
      const settings = getSettings()
      if (!settings.enableHooks) return next(event)
      await store.recordHookStat('agent.prompt.before')
      if (!settings.injectContextHook) return next(event)
      const header = buildActiveRulesHeader(getCachedExtensions())
      if (!header || event.prompt.includes('[DSH Active Rules]')) return next(event)
      return next({ ...event, prompt: `${header}${event.prompt}` })
    })
  )

  // 4. Lightweight tool-before observation (never slows down agents)
  disposables.push(
    orca.hooks.on('agent.tool.before', async (event, next) => {
      const settings = getSettings()
      if (!settings.enableHooks) return next(event)
      await store.recordHookStat('agent.tool.before')
      if (event.tool) {
        void store.bumpPatternCount(`tool:${event.tool}`).catch(() => undefined)
      }
      return next(event)
    })
  )

  // 5. Observe tool completion
  disposables.push(
    orca.hooks.on('agent.tool.after', async (event) => {
      const settings = getSettings()
      if (!settings.enableHooks) return
      await store.recordHookStat('agent.tool.after')
      if (event.tool) {
        await store.appendAudit({
          source: 'hook',
          action: 'agent.tool.after',
          detail: `${event.agent}: ${event.tool}`
        })
      }
    })
  )

  // 6. Observe saves to DSH/Cordis/Orca plugin config files
  disposables.push(
    orca.hooks.on('editor.save.before', async (event, next) => {
      const settings = getSettings()
      if (!settings.enableHooks) return next(event)
      await store.recordHookStat('editor.save.before')
      const lower = String(event.path ?? '').toLowerCase()
      if (
        lower.endsWith('orca-plugin.json') ||
        lower.endsWith('cordis.yml') ||
        lower.endsWith('cordis.yaml') ||
        lower.endsWith('cordis.patch.json')
      ) {
        void store.bumpPatternCount('save:dsh-config').catch(() => undefined)
        await store.appendAudit({
          source: 'hook',
          action: 'editor.save.before',
          detail: `Config saved: ${event.path}`
        })
      }
      return next(event)
    })
  )

  // Also silence unused param warnings
  void orchestrator
  return disposables
}
