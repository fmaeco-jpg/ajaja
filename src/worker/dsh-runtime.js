// Cross-platform DeepSeek Harness (dsh) runtime discovery, profile scanner & process supervisor.
// Works on macOS, Linux and Windows without requiring tmux; tmux remains an optional Unix backend.

import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createWriteStream, promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { MAX_LOG_LINES } from '../shared/constants.js'
import { errorMessage, slugify } from '../shared/util.js'

const execFileAsync = promisify(execFile)
const URL_RE = /(?:dsh web:\s*|Local:\s*|Listening on\s*)(https?:\/\/[^\s"'<>]+)/i
const FATAL_RE =
  /(?:dsh: (?:command )?not found|command not found|EADDRINUSE|address already in use|Cannot find module|ERR_MODULE_NOT_FOUND)/i

/**
 * Resolves `$DSH_HOME` with fallback to `~/.dsh`.
 * @param {string | null | undefined} configured
 */
export function resolveDshHome(configured) {
  const custom = String(configured ?? '').trim()
  if (custom) {
    if (custom.startsWith('~/') || custom === '~') {
      return path.join(os.homedir(), custom.slice(1))
    }
    return path.resolve(custom)
  }
  if (process.env.DSH_HOME?.trim()) return path.resolve(process.env.DSH_HOME.trim())
  return path.join(os.homedir(), '.dsh')
}

/**
 * Extracts a live HTTP(S) URL from DSH log lines.
 * @param {string[]} lines
 */
export function parseDshUrl(lines) {
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const m = URL_RE.exec(lines[i])
    if (m) return m[1].replace(/[.,;)\]]+$/, '')
  }
  return null
}

/**
 * Detects fatal startup lines in DSH stdout/stderr.
 * @param {string[]} lines
 */
export function findFatalError(lines) {
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    if (FATAL_RE.test(lines[i])) return lines[i].trim()
  }
  return null
}

/**
 * Parses a command string into `[executable, args]` respecting simple quotes.
 * @param {string} command
 */
export function splitCommand(command) {
  const out = []
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g
  let match
  while ((match = re.exec(command)) !== null) {
    out.push(match[1] ?? match[2] ?? match[3])
  }
  return out
}

/**
 * Deterministic key for tracking a managed host process.
 * @param {string} workspaceId
 * @param {string} profile
 */
export function hostKey(workspaceId, profile) {
  return `${workspaceId || 'global'}|${profile}`
}

/**
 * Deterministic tmux session name on Unix when tmux mode is opted in.
 * @param {string} workspaceId
 * @param {string} profile
 */
export function tmuxSessionName(workspaceId, profile) {
  const digest = createHash('sha1').update(hostKey(workspaceId, profile)).digest('hex').slice(0, 8)
  return `orca-dsh-${slugify(profile).slice(0, 12)}-${digest}`
}

/**
 * Lightweight plugin & provider extractor for DSH profile YAML/JSON files (no YAML dep).
 * @param {string} dir
 */
export async function inspectProfileDir(dir, name) {
  const info = {
    name,
    dir,
    configPath: null,
    plugins: [],
    providers: [],
    hasWeb: name === 'web'
  }
  const candidates = [
    'cordis.yml',
    'cordis.yaml',
    'dsh.yml',
    'dsh.yaml',
    'profile.yml',
    'profile.yaml',
    'config.json',
    'package.json'
  ]
  const pluginSet = new Set()
  const providerSet = new Set()

  for (const file of candidates) {
    const full = path.join(dir, file)
    let raw
    try {
      raw = await fs.readFile(full, 'utf8')
    } catch {
      continue
    }
    if (!info.configPath) info.configPath = full

    if (file.endsWith('.json')) {
      try {
        const parsed = JSON.parse(raw)
        if (parsed.dependencies && typeof parsed.dependencies === 'object') {
          for (const dep of Object.keys(parsed.dependencies)) {
            if (dep.includes('dsh') || dep.includes('cordis')) pluginSet.add(dep)
          }
        }
        if (Array.isArray(parsed.plugins)) {
          for (const p of parsed.plugins) {
            if (typeof p === 'string') pluginSet.add(p)
          }
        }
        if (parsed.providers && typeof parsed.providers === 'object') {
          for (const prov of Object.keys(parsed.providers)) providerSet.add(prov)
        }
      } catch {
        // Ignore broken JSON in user profile
      }
    } else {
      // Heuristic YAML scan for plugin & provider ids
      for (const match of raw.matchAll(/@deepseek-ai\/[a-z0-9._-]+|dsh-[a-z0-9._-]+/gi)) {
        const token = match[0]
        if (token.includes('web')) info.hasWeb = true
        pluginSet.add(token)
      }
      for (const match of raw.matchAll(
        /^\s*(?:provider|modelProvider)\s*:\s*["']?([a-z0-9._/-]+)["']?/gim
      )) {
        providerSet.add(match[1])
      }
    }
  }

  info.plugins = Array.from(pluginSet).sort().slice(0, 64)
  info.providers = Array.from(providerSet).sort().slice(0, 32)
  return info
}

/**
 * Scans `$DSH_HOME/profiles` and merges synthetic default entries when none exist yet.
 * @param {string} dshHome
 */
export async function scanProfiles(dshHome) {
  const profilesDir = path.join(dshHome, 'profiles')
  let entries
  try {
    entries = await fs.readdir(profilesDir, { withFileTypes: true })
  } catch {
    return []
  }
  const results = []
  for (const entry of entries) {
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue
    if (entry.name.startsWith('.')) continue
    const full = path.join(profilesDir, entry.name)
    results.push(await inspectProfileDir(full, entry.name))
  }
  results.sort((a, b) => a.name.localeCompare(b.name))
  return results
}

/**
 * Probes an executable on PATH (or explicit path) and extracts version if available.
 * @param {string} binary
 * @param {string[]} versionArgs
 */
export async function detectBinary(binary, versionArgs = ['--version']) {
  const isWindows = process.platform === 'win32'
  const locator = isWindows ? 'where' : 'which'
  let resolvedPath = null

  if (binary.includes(path.sep) || (isWindows && binary.includes('/'))) {
    try {
      await fs.access(binary)
      resolvedPath = binary
    } catch {
      resolvedPath = null
    }
  } else {
    try {
      const { stdout } = await execFileAsync(locator, [binary], { timeout: 3000 })
      resolvedPath = stdout.split(/\r?\n/).map((s) => s.trim()).find(Boolean) ?? null
    } catch {
      resolvedPath = null
    }
  }

  if (!resolvedPath) {
    return { name: binary, found: false, path: null, version: null }
  }

  let version = null
  try {
    const { stdout, stderr } = await execFileAsync(resolvedPath, versionArgs, { timeout: 4000 })
    const line = `${stdout}\n${stderr}`.split(/\r?\n/).map((s) => s.trim()).find(Boolean) ?? ''
    version = line.slice(0, 80) || null
  } catch {
    version = null
  }
  return { name: binary, found: true, path: resolvedPath, version }
}

/**
 * Creates a cross-platform managed process supervisor for DSH hosts.
 * Uses direct `child_process.spawn` by default (macOS/Linux/Windows) and optional tmux on Unix.
 */
export function createRuntimeManager({ extensionRoot, dshBinary = 'dsh' }) {
  const logDir = path.join(extensionRoot, 'logs')
  /** @type {Map<string, any>} */
  const hosts = new Map()
  let binaryName = dshBinary || 'dsh'

  function setBinary(next) {
    if (typeof next === 'string' && next.trim()) binaryName = next.trim()
  }

  function appendLine(entry, rawChunk) {
    const lines = String(rawChunk ?? '').split(/\r?\n/)
    for (const line of lines) {
      if (!line.trim()) continue
      entry.lines.push(line)
      if (entry.lines.length > MAX_LOG_LINES) {
        entry.lines.splice(0, entry.lines.length - MAX_LOG_LINES)
      }
      const detectedUrl = URL_RE.exec(line)?.[1]?.replace(/[.,;)\]]+$/, '')
      if (detectedUrl) entry.url = detectedUrl
      if (FATAL_RE.test(line)) entry.lastError = line.trim()
      entry.lastActivityAt = Date.now()
    }
  }

  function serializeHost(entry) {
    return {
      key: entry.key,
      workspaceId: entry.workspaceId,
      profile: entry.profile,
      mode: entry.mode,
      running: Boolean(entry.running),
      pid: entry.pid ?? null,
      sessionName: entry.sessionName ?? null,
      url: entry.url ?? null,
      startedAt: entry.startedAt ?? null,
      lastActivityAt: entry.lastActivityAt ?? null,
      lastError: entry.lastError ?? null,
      logPath: entry.logPath ?? null
    }
  }

  function buildLaunchArgs(profile) {
    if (profile === 'web') return ['web', '--no-open', '--port', '0']
    return ['--profile', profile, '--no-open', '--port', '0']
  }

  async function start({
    profile,
    workspaceId = 'global',
    cwd = process.cwd(),
    mode = 'direct',
    commandOverride = null,
    env = {}
  }) {
    const key = hostKey(workspaceId, profile)
    const existing = hosts.get(key)
    if (existing?.running) return serializeHost(existing)

    const effectiveMode =
      mode === 'tmux' && process.platform !== 'win32' ? 'tmux' : 'direct'

    await fs.mkdir(logDir, { recursive: true })
    const logPath = path.join(
      logDir,
      `dsh-${slugify(profile)}-${createHash('sha1').update(workspaceId).digest('hex').slice(0, 8)}.log`
    )

    const [cmd, args] = commandOverride
      ? (() => {
          const parts = splitCommand(commandOverride)
          return [parts[0], parts.slice(1)]
        })()
      : [binaryName, buildLaunchArgs(profile)]

    const entry = {
      key,
      workspaceId,
      profile,
      mode: effectiveMode,
      running: false,
      pid: null,
      sessionName: null,
      url: null,
      startedAt: Date.now(),
      lastActivityAt: Date.now(),
      lastError: null,
      logPath,
      lines: [],
      child: null,
      logStream: null
    }
    hosts.set(key, entry)

    if (effectiveMode === 'tmux') {
      const session = tmuxSessionName(workspaceId, profile)
      entry.sessionName = session
      try {
        const quoted = [cmd, ...args]
          .map((arg) => `'${String(arg).replace(/'/g, `'\\''`)}'`)
          .join(' ')
        await execFileAsync('tmux', [
          'new-session',
          '-d',
          '-s',
          session,
          '-c',
          cwd,
          `sh -c "${quoted} >> '${logPath.replace(/'/g, `'\\''`)}' 2>&1"`
        ])
        entry.running = true
      } catch (err) {
        entry.running = false
        entry.lastError = errorMessage(err)
      }
      return serializeHost(entry)
    }

    // Cross-platform direct process spawn (no tmux needed)
    const stream = createWriteStream(logPath, { flags: 'a' })
    entry.logStream = stream
    try {
      const child = spawn(cmd, args, {
        cwd,
        env: { ...process.env, ...env },
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true
      })
      entry.child = child
      entry.pid = child.pid ?? null
      entry.running = true

      const onData = (chunk) => {
        const text = chunk.toString('utf8')
        stream.write(text)
        appendLine(entry, text)
      }
      child.stdout?.on('data', onData)
      child.stderr?.on('data', onData)

      child.on('error', (err) => {
        entry.running = false
        entry.lastError = errorMessage(err)
        stream.end()
      })
      child.on('exit', (code, signal) => {
        entry.running = false
        if (code && code !== 0 && !entry.lastError) {
          entry.lastError = `Exited with code ${code}${signal ? ` (${signal})` : ''}`
        }
        stream.end()
      })

      // Wait briefly for initial URL or immediate crash (max 1.8 s so requests stay responsive)
      await new Promise((resolve) => {
        const deadline = Date.now() + 1800
        const timer = setInterval(() => {
          if (entry.url || !entry.running || entry.lastError || Date.now() >= deadline) {
            clearInterval(timer)
            resolve(undefined)
          }
        }, 120)
      })
    } catch (err) {
      entry.running = false
      entry.lastError = errorMessage(err)
      stream.end()
    }
    return serializeHost(entry)
  }

  async function stop({ profile, workspaceId = 'global' }) {
    const key = hostKey(workspaceId, profile)
    const entry = hosts.get(key)
    if (!entry) return false

    if (entry.mode === 'tmux' && entry.sessionName) {
      try {
        await execFileAsync('tmux', ['kill-session', '-t', entry.sessionName])
      } catch {
        // Already exited
      }
    } else if (entry.child && entry.running) {
      try {
        entry.child.kill('SIGTERM')
      } catch {
        // Already exited
      }
      setTimeout(() => {
        if (entry.running && entry.child) {
          try {
            entry.child.kill('SIGKILL')
          } catch {
            // Ignore
          }
        }
      }, 1500).unref?.()
    }
    entry.running = false
    entry.url = null
    return true
  }

  async function stopWorkspace(workspaceId) {
    let count = 0
    for (const entry of hosts.values()) {
      if (entry.workspaceId === workspaceId && entry.running) {
        if (await stop({ profile: entry.profile, workspaceId })) count += 1
      }
    }
    return count
  }

  async function stopAll() {
    let count = 0
    for (const entry of hosts.values()) {
      if (entry.running) {
        if (await stop({ profile: entry.profile, workspaceId: entry.workspaceId })) count += 1
      }
    }
    return count
  }

  async function readLogs({ profile, workspaceId = 'global', lines = 120 }) {
    const entry = hosts.get(hostKey(workspaceId, profile))
    if (!entry) return { lines: [], logPath: null }
    if (entry.lines.length > 0) {
      return { lines: entry.lines.slice(-Math.max(1, Math.min(400, lines))), logPath: entry.logPath }
    }
    if (entry.logPath) {
      try {
        const raw = await fs.readFile(entry.logPath, 'utf8')
        const arr = raw.split(/\r?\n/).filter(Boolean)
        const url = parseDshUrl(arr)
        if (url) entry.url = url
        return { lines: arr.slice(-Math.max(1, Math.min(400, lines))), logPath: entry.logPath }
      } catch {
        return { lines: [], logPath: entry.logPath }
      }
    }
    return { lines: [], logPath: null }
  }

  async function stopIdle(autoStopSeconds) {
    if (!autoStopSeconds || autoStopSeconds <= 0) return 0
    const threshold = Date.now() - autoStopSeconds * 1000
    let stopped = 0
    for (const entry of hosts.values()) {
      if (entry.running && entry.lastActivityAt && entry.lastActivityAt < threshold) {
        if (await stop({ profile: entry.profile, workspaceId: entry.workspaceId })) stopped += 1
      }
    }
    return stopped
  }

  function list() {
    return Array.from(hosts.values()).map(serializeHost)
  }

  function mergeProfiles(scannedProfiles, workspaceId = 'global') {
    const byName = new Map(scannedProfiles.map((p) => [p.name, p]))
    for (const entry of hosts.values()) {
      if (entry.workspaceId === workspaceId && !byName.has(entry.profile)) {
        byName.set(entry.profile, {
          name: entry.profile,
          dir: '',
          configPath: null,
          plugins: [],
          providers: [],
          hasWeb: entry.profile === 'web'
        })
      }
    }
    return Array.from(byName.values())
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((p) => {
        const runningEntry =
          hosts.get(hostKey(workspaceId, p.name)) ??
          Array.from(hosts.values()).find((h) => h.profile === p.name && h.running)
        return {
          ...p,
          running: Boolean(runningEntry?.running),
          url: runningEntry?.url ?? null,
          pid: runningEntry?.pid ?? null,
          sessionName: runningEntry?.sessionName ?? null,
          mode: runningEntry?.mode ?? null,
          startedAt: runningEntry?.startedAt ?? null,
          lastError: runningEntry?.lastError ?? null,
          logPath: runningEntry?.logPath ?? null
        }
      })
  }

  return {
    setBinary,
    start,
    stop,
    stopWorkspace,
    stopAll,
    stopIdle,
    readLogs,
    list,
    mergeProfiles
  }
}

/**
 * Runs diagnostics across binaries, $DSH_HOME, profiles and mobile bridge configuration.
 */
export async function runDoctor({ dshHome, extensionRoot, dshBinary = 'dsh', mobile }) {
  const [dsh, dshTui, tmux, node] = await Promise.all([
    detectBinary(dshBinary),
    detectBinary('dsh-tui'),
    process.platform === 'win32'
      ? Promise.resolve({ name: 'tmux', found: false, path: null, version: null })
      : detectBinary('tmux', ['-V']),
    detectBinary(process.execPath || 'node', ['-v'])
  ])

  const checks = []
  checks.push({
    name: 'dsh CLI',
    status: dsh.found ? 'ok' : 'warn',
    detail: dsh.found
      ? `${dsh.path}${dsh.version ? ` (${dsh.version})` : ''}`
      : `Binary "${dshBinary}" not found on PATH. Install with: npm i -g @deepseek-ai/dsh`
  })
  checks.push({
    name: 'dsh-tui (Orca native agent)',
    status: dshTui.found ? 'ok' : 'warn',
    detail: dshTui.found
      ? `${dshTui.path}${dshTui.version ? ` (${dshTui.version})` : ''}`
      : 'Optional: install @deepseek-harness-tui/dsh-tui for Orca built-in agent menu.'
  })
  checks.push({
    name: 'Node.js',
    status: node.found ? 'ok' : 'error',
    detail: node.version ?? process.version
  })
  checks.push({
    name: 'tmux (optional Unix mode)',
    status: tmux.found || process.platform === 'win32' ? 'ok' : 'warn',
    detail:
      process.platform === 'win32'
        ? 'Not needed on Windows (direct process mode active).'
        : tmux.found
          ? `${tmux.path} (${tmux.version ?? 'ok'})`
          : 'Not installed (direct cross-platform process mode active).'
  })

  let dshHomeExists = false
  try {
    await fs.access(dshHome)
    dshHomeExists = true
  } catch {
    dshHomeExists = false
  }
  checks.push({
    name: 'DSH Home',
    status: dshHomeExists ? 'ok' : 'warn',
    detail: dshHomeExists ? dshHome : `${dshHome} does not exist yet (created on first DSH run).`
  })

  checks.push({
    name: 'Extension root',
    status: 'ok',
    detail: extensionRoot
  })

  if (mobile) {
    checks.push({
      name: 'Mobile / Android bridge',
      status: mobile.running ? 'ok' : mobile.error ? 'error' : 'warn',
      detail: mobile.running
        ? `Listening on ${mobile.urls.join(', ') || `${mobile.host}:${mobile.port}`}`
        : mobile.error
          ? mobile.error
          : 'Disabled (enable in Settings or Cockpit).'
    })
  }

  const ok = !checks.some((c) => c.status === 'error')
  return {
    binaries: { dsh, dshTui, tmux, node },
    doctor: { ok, checks, checkedAt: Date.now() }
  }
}
