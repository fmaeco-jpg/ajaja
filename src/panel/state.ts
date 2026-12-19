// Shared reactive atoms & worker RPC actions for the DSH Orchestrator TSX panel.

import { atom, derived, env, plugin, read, set } from 'orca'
import { localeOf, t } from '../shared/i18n.js'
import type { ExtensionKind, StateSnapshot } from '../protocol'

export const snapshot = atom<StateSnapshot | null>('snapshot', null)
export const loading = atom('loading', false)
export const busyAction = atom<string | null>('busyAction', null)
export const errorMsg = atom<string | null>('errorMsg', null)
export const infoMsg = atom<string | null>('infoMsg', null)
export const activeTab = atom('activeTab', 'chat', { persist: 'plugin' })
export const chatDraft = atom('chatDraft', '')

// Form drafts (kept in keyed memory atoms so hot reload preserves them!)
export const profileLogs = atom<{ profile: string; lines: string[]; logPath: string | null } | null>(
  'profileLogs',
  null
)
export const pairingInfo = atom<{ urls: string[]; token: string | null; mcpUrl: string | null } | null>(
  'pairingInfo',
  null
)

export const dispatchMode = atom<'existing' | 'new-worktree'>('dispatchMode', 'existing')
export const dispatchTargetId = atom('dispatchTargetId', '')
export const dispatchAgent = atom('dispatchAgent', 'dsh')
export const dispatchWorktreeName = atom('dispatchWorktreeName', '')
export const dispatchPrompt = atom('dispatchPrompt', '')

export const extName = atom('extName', '')
export const extKind = atom<ExtensionKind>('extKind', 'dsh-plugin')
export const extInstruction = atom('extInstruction', '')
export const extSchedule = atom('extSchedule', '0 9 * * 1-5')
export const reviseTargetId = atom<string | null>('reviseTargetId', null)
export const reviseInstruction = atom('reviseInstruction', '')

export const ideaTitle = atom('ideaTitle', '')
export const ideaKind = atom<ExtensionKind>('ideaKind', 'dsh-plugin')
export const ideaInstruction = atom('ideaInstruction', '')

export const locale = derived<'de' | 'en'>(() => localeOf(read(snapshot)?.locale ?? env.locale))
export const tr = (key: string): string => t(read(locale), key)

export const pendingExtensions = derived(() =>
  (read(snapshot)?.extensions ?? []).filter(
    (e) => e.status === 'pending_approval' || e.status === 'draft'
  )
)

export const activeExtensions = derived(() =>
  (read(snapshot)?.extensions ?? []).filter((e) => e.status === 'active')
)

export const runningProfiles = derived(() =>
  (read(snapshot)?.runtime.profiles ?? []).filter((p) => p.running)
)

export async function loadState(refreshRuntime = false): Promise<void> {
  set(loading, true)
  set(errorMsg, null)
  try {
    const data = await plugin.request('state.get', { refreshRuntime })
    set(snapshot, data)
  } catch (err) {
    set(errorMsg, err instanceof Error ? err.message : String(err))
  } finally {
    set(loading, false)
  }
}

export async function runAction(
  label: string,
  fn: () => Promise<void>,
  successText?: string
): Promise<void> {
  set(busyAction, label)
  set(errorMsg, null)
  set(infoMsg, null)
  try {
    await fn()
    if (successText) set(infoMsg, successText)
    await loadState(false)
  } catch (err) {
    set(errorMsg, err instanceof Error ? err.message : String(err))
  } finally {
    set(busyAction, null)
  }
}

export async function syncLocaleToWorker(): Promise<void> {
  try {
    await plugin.request('locale.set', { locale: env.locale })
  } catch {
    // Non-fatal
  }
}
