// Small deterministic utility helpers safe in Node, Orca worker and TSX panels.

/** @param {string} value */
export function slugify(value) {
  const cleaned = String(value ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
  return cleaned || 'extension'
}

/** @param {string} prefix */
export function makeId(prefix = 'item') {
  const rand = Math.random().toString(36).slice(2, 8)
  return `${prefix}-${Date.now().toString(36)}-${rand}`
}

/**
 * Checks whether a workspace lives on the local desktop filesystem (never SSH/runtime/WSL UNC).
 * Per Orca docs, hooks must skip injecting desktop paths into remote or WSL launches.
 * @param {{ hostId?: string | null; path?: string | null } | null | undefined} workspace
 */
export function isLocalDesktopWorkspace(workspace) {
  if (!workspace) return false
  const hostId = workspace.hostId ?? null
  if (hostId !== null && hostId !== 'local') return false
  const wsPath = String(workspace.path ?? '').toLowerCase()
  if (
    wsPath.startsWith('\\\\wsl.localhost\\') ||
    wsPath.startsWith('\\\\wsl$\\') ||
    wsPath.startsWith('//wsl.localhost/') ||
    wsPath.startsWith('//wsl$/')
  ) {
    return false
  }
  return true
}

/**
 * Ensures a relative path stays inside its root directory (no absolute path, no `..`, no null byte).
 * @param {string} relPath
 */
export function isSafeRelativePath(relPath) {
  if (typeof relPath !== 'string' || !relPath.trim()) return false
  if (relPath.includes('\0') || relPath.startsWith('/') || relPath.startsWith('\\')) return false
  if (/^[a-zA-Z]:/.test(relPath)) return false
  const normalized = relPath.replace(/\\/g, '/')
  const parts = normalized.split('/')
  for (const part of parts) {
    if (!part || part === '.' || part === '..') return false
    if (/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(part)) return false
  }
  return true
}

/**
 * Escapes HTML special characters for safe rendering in companion UI.
 * @param {unknown} value
 */
export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/**
 * Truncates text cleanly without splitting unnecessarily long outputs.
 * @param {unknown} value
 * @param {number} maxLen
 */
export function truncate(value, maxLen = 160) {
  const s = String(value ?? '')
  return s.length <= maxLen ? s : `${s.slice(0, Math.max(0, maxLen - 1))}…`
}

/**
 * Bumps a semver patch version string (`0.1.0` -> `0.1.1`).
 * @param {string} version
 */
export function bumpPatch(version) {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(version ?? '').trim())
  if (!m) return '0.1.0'
  return `${m[1]}.${m[2]}.${Number(m[3]) + 1}`
}

/**
 * Formats a timestamp safely as ISO or compact time string.
 * @param {number | null | undefined} ts
 */
export function formatTimeShort(ts) {
  if (!ts || !Number.isFinite(ts)) return '—'
  const d = new Date(ts)
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  const ss = String(d.getSeconds()).padStart(2, '0')
  return `${hh}:${mm}:${ss}`
}

/**
 * Masks a token for display in UI/logs.
 * @param {string | null | undefined} token
 */
export function maskToken(token) {
  if (!token || typeof token !== 'string') return null
  if (token.length <= 10) return '••••'
  return `${token.slice(0, 4)}…${token.slice(-4)}`
}

/**
 * Normalizes a plain error into a message string.
 * @param {unknown} err
 */
export function errorMessage(err) {
  if (err instanceof Error) return err.message
  return String(err)
}
