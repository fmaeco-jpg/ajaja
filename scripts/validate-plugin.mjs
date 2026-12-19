#!/usr/bin/env node
// Strict local validator for orca-plugin.json (manifestVersion 2) and plugin bundle rules.

import { promises as fs } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')

const TOP_KEYS = new Set([
  '$schema',
  'manifestVersion',
  'execution',
  'id',
  'publisher',
  'name',
  'version',
  'description',
  'author',
  'repository',
  'license',
  'homepage',
  'icon',
  'engines',
  'main',
  'contributes',
  'capabilities',
  'cover',
  'screenshots',
  'pluginApi'
])

const CONTRIB_KEYS = new Set([
  'panels',
  'commands',
  'events',
  'hooks',
  'languagePacks',
  'keybindings',
  'vmRecipes',
  'themes',
  'terminalThemes',
  'iconThemes',
  'fonts',
  'syntaxes',
  'customEditors',
  'newFiles',
  'settings',
  'statusBarItems',
  'mcpServers',
  'agentHarnesses',
  'skills',
  'taskSources',
  'connections',
  'sidebarCards'
])

const VALID_EXECUTION = new Set(['data', 'declarative', 'sandboxed-ui', 'trusted-worker'])
const VALID_CAPABILITIES = new Set([
  'workspace:read',
  'workspace:write',
  'agent:read',
  'agent:launch',
  'terminal:send',
  'terminal:read',
  'notifications:show',
  'storage:own',
  'secrets:own',
  'settings:own',
  'appearance:write',
  'workspace:create',
  'automation:read',
  'automation:write',
  'history:read'
])
const VALID_EVENTS = new Set([
  'workspace.created',
  'workspace.removed',
  'agent.status.changed',
  'workspace.changed',
  'editor.typography.changed'
])
const VALID_HOOKS = new Set([
  'terminal.send',
  'workspace.create.before',
  'workspace.create.after',
  'agent.launch.before',
  'agent.prompt.before',
  'agent.tool.before',
  'agent.tool.after',
  'editor.save.before'
])
const VALID_HOST_METHODS = new Set([
  'workspace.readContext',
  'terminal.sendText',
  'notifications.show',
  'storage.get',
  'storage.set',
  'storage.delete',
  'storage.keys',
  'secrets.get',
  'secrets.set',
  'secrets.delete',
  'secrets.protection',
  'settings.get',
  'settings.set',
  'shell.openExternal',
  'files.saveAs',
  'plugin.request',
  'agents.list',
  'events.subscribe',
  'statusBar.update',
  'appearance.read',
  'appearance.apply',
  'workspace.list',
  'project.list',
  'workspace.open',
  'workspace.rename',
  'terminal.create',
  'terminal.read',
  'agent.launch',
  'editor.open',
  'commands.run',
  'project.setHidden',
  'terminal.list',
  'terminal.focus',
  'terminal.close',
  'workspace.create',
  'agent.resume',
  'automation.list',
  'automation.create',
  'automation.update',
  'automation.delete',
  'agent.listSessions',
  'editor.readTypography'
])

const PANEL_ALLOWED_METHODS = new Set([
  'workspace.readContext',
  'notifications.show',
  'storage.get',
  'storage.set',
  'storage.delete',
  'storage.keys',
  'secrets.get',
  'secrets.set',
  'secrets.delete',
  'secrets.protection',
  'settings.get',
  'settings.set',
  'shell.openExternal',
  'files.saveAs',
  'plugin.request',
  'agents.list',
  'events.subscribe',
  'editor.readTypography'
])

const FORBIDDEN_BINARY_EXT = new Set([
  '.exe',
  '.dll',
  '.so',
  '.dylib',
  '.node',
  '.zip',
  '.tar',
  '.gz',
  '.ttf',
  '.otf'
])

const errors = []
const warnings = []

function err(msg) {
  errors.push(msg)
}
function warn(msg) {
  warnings.push(msg)
}

async function exists(relPath) {
  try {
    await fs.access(path.join(ROOT, relPath))
    return true
  } catch {
    return false
  }
}

async function walk(dir, out = []) {
  const entries = await fs.readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    if (entry.name === '.git' || entry.name === 'node_modules' || entry.name === '.orca') continue
    const full = path.join(dir, entry.name)
    if (entry.isSymbolicLink()) {
      err(`Symlink forbidden in plugin repo: ${path.relative(ROOT, full)}`)
      continue
    }
    if (entry.isDirectory()) await walk(full, out)
    else out.push(full)
  }
  return out
}

const manifestRaw = await fs.readFile(path.join(ROOT, 'orca-plugin.json'), 'utf8')
const manifest = JSON.parse(manifestRaw)

for (const key of Object.keys(manifest)) {
  if (!TOP_KEYS.has(key)) err(`Unknown top-level key: ${key}`)
}
if (manifest.manifestVersion !== 2) err(`manifestVersion must be 2, got ${manifest.manifestVersion}`)
if (!VALID_EXECUTION.has(manifest.execution)) err(`Invalid execution profile: ${manifest.execution}`)
if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(manifest.id ?? '')) err(`Invalid kebab-case id: ${manifest.id}`)
if (String(manifest.id ?? '').startsWith('orca-')) err(`Reserved id prefix "orca-"`)
if (manifest.publisher !== undefined) warn('Field "publisher" is deprecated since Orca 1.4.246')
if (!/^\d+\.\d+\.\d+/.test(manifest.version ?? '')) err(`Invalid semver version: ${manifest.version}`)
if (!manifest.engines?.orca?.startsWith('>=')) err('engines.orca must start with ">="')
if (!manifest.license && !(await exists('LICENSE'))) err('Missing license field or LICENSE file')

if (manifest.execution === 'trusted-worker') {
  if (!manifest.main) err('trusted-worker requires "main"')
  else if (!(await exists(manifest.main))) err(`Missing main entry file: ${manifest.main}`)
  else {
    const workerSrc = await fs.readFile(path.join(ROOT, manifest.main), 'utf8')
    if (!/export\s+default\s+(?:async\s+)?function\s+activate\b/.test(workerSrc)) {
      err(`${manifest.main} must have "export default async function activate(orca)"`)
    }
  }
}

const contrib = manifest.contributes ?? {}
for (const key of Object.keys(contrib)) {
  if (!CONTRIB_KEYS.has(key)) err(`Unknown contributes key: ${key}`)
}

const commandIds = new Set()
for (const cmd of contrib.commands ?? []) {
  if (commandIds.has(cmd.id)) err(`Duplicate command id: ${cmd.id}`)
  commandIds.add(cmd.id)
}

for (const kb of contrib.keybindings ?? []) {
  if (!commandIds.has(kb.command)) err(`Keybinding references unknown command: ${kb.command}`)
}

for (const item of contrib.statusBarItems ?? []) {
  if (item.command && !commandIds.has(item.command)) {
    err(`StatusBarItem "${item.id}" references unknown command: ${item.command}`)
  }
}

for (const panel of contrib.panels ?? []) {
  if (!(await exists(panel.entry))) err(`Missing panel entry: ${panel.entry}`)
  const st = await fs.stat(path.join(ROOT, panel.entry))
  if (st.size > 10 * 1024 * 1024) err(`Panel entry exceeds 10 MiB: ${panel.entry}`)
}

for (const ev of contrib.events ?? []) {
  if (!VALID_EVENTS.has(ev.on)) err(`Invalid event name: ${ev.on}`)
}
if ((contrib.events ?? []).length > 5) err('At most 5 events allowed')

for (const hk of contrib.hooks ?? []) {
  if (!VALID_HOOKS.has(hk.event)) err(`Invalid hook event: ${hk.event}`)
}
if ((contrib.hooks ?? []).length > 8) err('At most 8 hooks allowed')

const declaredCaps = new Set()
for (const cap of manifest.capabilities ?? []) {
  if (!VALID_CAPABILITIES.has(cap.kind)) err(`Invalid capability: ${cap.kind}`)
  declaredCaps.add(cap.kind)
}
if ((contrib.settings ?? []).length > 0 && !declaredCaps.has('settings:own')) {
  err('contributes.settings requires "settings:own" capability')
}

// Check all repository files for limits & binaries + host.call audit
const files = await walk(ROOT)
if (files.length > 2000) err(`Too many files (${files.length} > 2000)`)
let totalBytes = 0
for (const full of files) {
  const rel = path.relative(ROOT, full)
  const ext = path.extname(full).toLowerCase()
  if (FORBIDDEN_BINARY_EXT.has(ext)) err(`Forbidden binary/font file: ${rel}`)
  const st = await fs.stat(full)
  totalBytes += st.size

  if (/\.(?:ts|tsx|mts|jsx)$/.test(rel) && st.size > 1024 * 1024) {
    err(`Transpiled source exceeds 1 MiB limit: ${rel}`)
  }

  if (rel.startsWith('src/') && /\.(?:js|mjs|ts|tsx)$/.test(rel)) {
    const code = await fs.readFile(full, 'utf8')
    const isPanel = rel === 'src/panel.tsx' || rel.startsWith('src/panel/')
    for (const m of code.matchAll(/host\.call\(\s*['"]([a-zA-Z0-9._-]+)['"]/g)) {
      const method = m[1]
      if (!VALID_HOST_METHODS.has(method)) err(`Unknown host API method "${method}" in ${rel}`)
      if (isPanel && !PANEL_ALLOWED_METHODS.has(method)) {
        err(`Worker-only host method "${method}" called from panel file ${rel}`)
      }
    }
    // Check worker never value-imports 'orca' at top-level
    if (rel.startsWith('src/worker/') && /^import\s+(?!type\s).*from\s+['"]orca(?:\/worker)?['"]/m.test(code)) {
      err(`Worker file ${rel} must not value-import "orca"`)
    }
  }
}

if (totalBytes > 50 * 1024 * 1024) err(`Total plugin size exceeds 50 MiB (${totalBytes} bytes)`)

// Check declared commands are registered in worker
if (manifest.main && (await exists(manifest.main))) {
  const workerSrc = await fs.readFile(path.join(ROOT, manifest.main), 'utf8')
  for (const cmd of contrib.commands ?? []) {
    if (!cmd.action && !workerSrc.includes(`'${cmd.id}'`) && !workerSrc.includes(`"${cmd.id}"`)) {
      err(`Worker command "${cmd.id}" is not registered in ${manifest.main}`)
    }
  }
}

for (const w of warnings) console.warn(`WARN: ${w}`)
if (errors.length > 0) {
  for (const e of errors) console.error(`ERROR: ${e}`)
  console.error(`\nValidation FAILED (${errors.length} error(s), ${warnings.length} warning(s))`)
  process.exit(1)
}
console.log(
  `Validation PASSED: ${manifest.id}@${manifest.version} (${files.length} files, ${totalBytes} bytes, ${warnings.length} warning(s))`
)
