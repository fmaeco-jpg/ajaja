// Persistent state manager backed by Orca storage + optional shared snapshot for MCP stdio.

import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { MAX_AUDIT_ENTRIES, STORAGE_KEYS } from '../shared/constants.js'
import { makeId, truncate } from '../shared/util.js'

/**
 * Resolves the orchestrator data root directory.
 * @param {string | null | undefined} configured
 */
export function resolveExtensionRoot(configured) {
  const custom = String(configured ?? '').trim()
  if (custom) {
    if (custom.startsWith('~/') || custom === '~') {
      return path.join(os.homedir(), custom.slice(1))
    }
    return path.resolve(custom)
  }
  if (process.env.DSH_ORCHESTRATOR_HOME?.trim()) {
    return path.resolve(process.env.DSH_ORCHESTRATOR_HOME.trim())
  }
  return path.join(os.homedir(), '.dsh-orchestrator')
}

/**
 * Creates a small storage facade over `orca.storage` (or compatible in-memory adapter).
 * @param {{ storage: { get: (k: string) => Promise<any>, set: (k: string, v: any) => Promise<void> } }} orca
 */
export function createStore(orca) {
  async function readArray(key) {
    try {
      const value = await orca.storage.get(key)
      return Array.isArray(value) ? value : []
    } catch {
      return []
    }
  }

  async function readObject(key) {
    try {
      const value = await orca.storage.get(key)
      return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
    } catch {
      return {}
    }
  }

  return {
    async getIdeas() {
      return readArray(STORAGE_KEYS.ideas)
    },
    async setIdeas(ideas) {
      await orca.storage.set(STORAGE_KEYS.ideas, ideas)
    },
    async getExtensions() {
      return readArray(STORAGE_KEYS.extensions)
    },
    async setExtensions(extensions) {
      await orca.storage.set(STORAGE_KEYS.extensions, extensions)
    },
    async getAuditLog() {
      return readArray(STORAGE_KEYS.auditLog)
    },
    async appendAudit(entry) {
      const current = await readArray(STORAGE_KEYS.auditLog)
      const record = {
        id: makeId('log'),
        at: Date.now(),
        level: entry.level ?? 'info',
        source: entry.source ?? 'worker',
        action: truncate(entry.action ?? 'event', 80),
        detail: truncate(entry.detail ?? '', 400)
      }
      const next = [record, ...current].slice(0, MAX_AUDIT_ENTRIES)
      await orca.storage.set(STORAGE_KEYS.auditLog, next)
      return record
    },
    async clearAudit() {
      await orca.storage.set(STORAGE_KEYS.auditLog, [])
    },
    async getHookStats() {
      return readObject(STORAGE_KEYS.hookStats)
    },
    async recordHookStat(event, denied = false) {
      const stats = await readObject(STORAGE_KEYS.hookStats)
      const prev = stats[event] ?? { count: 0, lastAt: null, denied: 0 }
      stats[event] = {
        count: Number(prev.count ?? 0) + 1,
        lastAt: Date.now(),
        denied: Number(prev.denied ?? 0) + (denied ? 1 : 0)
      }
      await orca.storage.set(STORAGE_KEYS.hookStats, stats)
      return stats[event]
    },
    async getPatternCounts() {
      return readObject(STORAGE_KEYS.patternCounts)
    },
    async bumpPatternCount(key) {
      const counts = await readObject(STORAGE_KEYS.patternCounts)
      counts[key] = Number(counts[key] ?? 0) + 1
      await orca.storage.set(STORAGE_KEYS.patternCounts, counts)
      return counts[key]
    },
    async getLocale() {
      try {
        const value = await orca.storage.get(STORAGE_KEYS.locale)
        return typeof value === 'string' ? value : null
      } catch {
        return null
      }
    },
    async setLocale(locale) {
      await orca.storage.set(STORAGE_KEYS.locale, locale)
    },
    async getServers() {
      return readObject(STORAGE_KEYS.servers)
    },
    async setServers(servers) {
      await orca.storage.set(STORAGE_KEYS.servers, servers)
    },
    /**
     * Atomically exports a lightweight JSON snapshot so the standalone MCP stdio server
     * can read orchestrator state and exchange idea/draft requests without direct Orca IPC.
     * @param {string} extensionRoot
     * @param {Record<string, any>} snapshot
     */
    async writeSharedSnapshot(extensionRoot, snapshot) {
      await fs.mkdir(extensionRoot, { recursive: true })
      const target = path.join(extensionRoot, 'state.json')
      const tmp = `${target}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`
      await fs.writeFile(tmp, JSON.stringify(snapshot, null, 2), 'utf8')
      await fs.rename(tmp, target)
      return target
    },
    /**
     * Reads pending inbox items dropped by the standalone MCP stdio server.
     * @param {string} extensionRoot
     */
    async drainMcpInbox(extensionRoot) {
      const inboxDir = path.join(extensionRoot, 'mcp-inbox')
      let entries
      try {
        entries = await fs.readdir(inboxDir)
      } catch {
        return []
      }
      const items = []
      for (const name of entries.sort()) {
        if (!name.endsWith('.json')) continue
        const full = path.join(inboxDir, name)
        try {
          const raw = await fs.readFile(full, 'utf8')
          items.push(JSON.parse(raw))
          await fs.unlink(full)
        } catch {
          // Ignore malformed or concurrently removed inbox files
        }
      }
      return items
    }
  }
}
