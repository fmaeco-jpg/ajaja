import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import {
  createRuntimeManager,
  findFatalError,
  inspectProfileDir,
  isNodeCompatibleWithDsh,
  parseDshUrl,
  runHeadlessChatTurn,
  scanProfiles,
  splitCommand,
  tmuxSessionName
} from '../src/worker/dsh-runtime.js'

test('parseDshUrl extracts latest listening URL', () => {
  const lines = [
    'starting dsh...',
    'dsh web: http://127.0.0.1:4100',
    'Listening on http://127.0.0.1:4200/'
  ]
  assert.equal(parseDshUrl(lines), 'http://127.0.0.1:4200/')
  assert.equal(parseDshUrl(['no url here']), null)
})

test('findFatalError spots startup errors', () => {
  assert.match(findFatalError(['ok', 'Error: EADDRINUSE :::3080']), /EADDRINUSE/)
  assert.equal(findFatalError(['ready', 'listening']), null)
})

test('splitCommand respects quoted arguments', () => {
  assert.deepEqual(splitCommand('dsh --profile "my web" --port 0'), [
    'dsh',
    '--profile',
    'my web',
    '--port',
    '0'
  ])
})

test('tmuxSessionName is deterministic and sanitized', () => {
  const a = tmuxSessionName('ws-1', 'My Profile')
  const b = tmuxSessionName('ws-1', 'My Profile')
  const c = tmuxSessionName('ws-2', 'My Profile')
  assert.equal(a, b)
  assert.notEqual(a, c)
  assert.match(a, /^orca-dsh-/)
})

test('scanProfiles inspects YAML and JSON profile metadata', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-prof-'))
  try {
    const webDir = path.join(tmp, 'profiles', 'web')
    const acpDir = path.join(tmp, 'profiles', 'acp')
    await fs.mkdir(webDir, { recursive: true })
    await fs.mkdir(acpDir, { recursive: true })
    await fs.writeFile(
      path.join(webDir, 'cordis.yml'),
      'plugins:\n  - @deepseek-ai/dsh-web\n  - dsh-auto-memory\nprovider: deepseek\n',
      'utf8'
    )
    await fs.writeFile(
      path.join(acpDir, 'package.json'),
      JSON.stringify({
        dependencies: { '@deepseek-ai/dsh-acp': '0.2.0', lodash: '4.0.0' },
        providers: { ollama: {} }
      }),
      'utf8'
    )

    const profiles = await scanProfiles(tmp)
    assert.equal(profiles.length, 2)
    assert.equal(profiles[0].name, 'acp')
    assert.deepEqual(profiles[0].plugins, ['@deepseek-ai/dsh-acp'])
    assert.deepEqual(profiles[0].providers, ['ollama'])
    assert.equal(profiles[1].name, 'web')
    assert.ok(profiles[1].plugins.includes('dsh-auto-memory'))
    assert.ok(profiles[1].providers.includes('deepseek'))

    const single = await inspectProfileDir(webDir, 'web')
    assert.equal(single.hasWeb, true)
  } finally {
    await fs.rm(tmp, { recursive: true, force: true })
  }
})

test('createRuntimeManager spawns and stops a direct cross-platform process', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-rt-'))
  const manager = createRuntimeManager({ extensionRoot: tmp, dshBinary: process.execPath })
  try {
    const host = await manager.start({
      profile: 'mock',
      workspaceId: 'ws-1',
      cwd: tmp,
      mode: 'direct',
      commandOverride: `${process.execPath} -e "console.log('dsh web: http://127.0.0.1:49999'); setInterval(()=>{},1000)"`
    })
    assert.equal(host.running, true)
    assert.equal(host.mode, 'direct')
    assert.equal(host.url, 'http://127.0.0.1:49999')

    const logs = await manager.readLogs({ profile: 'mock', workspaceId: 'ws-1' })
    assert.ok(logs.lines.some((l) => l.includes('49999')))

    const stopped = await manager.stop({ profile: 'mock', workspaceId: 'ws-1' })
    assert.equal(stopped, true)
  } finally {
    await manager.stopAll()
    await fs.rm(tmp, { recursive: true, force: true })
  }
})

test('isNodeCompatibleWithDsh enforces @deepseek-ai/dsh engines range', () => {
  assert.equal(isNodeCompatibleWithDsh('v22.22.3'), false)
  assert.equal(isNodeCompatibleWithDsh('v24.22.2'), false)
  assert.equal(isNodeCompatibleWithDsh('v24.22.3'), true)
  assert.equal(isNodeCompatibleWithDsh('v25.0.0'), false)
  assert.equal(isNodeCompatibleWithDsh('v26.13.1'), true)
})

test('createRuntimeManager rejects Electron-reserved desktop profile', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-desk-'))
  const manager = createRuntimeManager({ extensionRoot: tmp, dshBinary: 'dsh' })
  try {
    const res = await manager.start({ profile: 'desktop', workspaceId: 'ws-1', cwd: tmp })
    assert.equal(res.running, false)
    assert.match(res.lastError ?? '', /Electron app/i)
  } finally {
    await fs.rm(tmp, { recursive: true, force: true })
  }
})

test('runHeadlessChatTurn speaks NDJSON over stdin/stdout with session resume', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-chat-'))
  const fakeDsh = path.join(tmp, 'fake-dsh')
  try {
    await fs.writeFile(
      fakeDsh,
      `#!/usr/bin/env node
import fs from 'node:fs';
const args = process.argv.slice(2);
if (args.includes('--version')) { console.log('0.3.0-test'); process.exit(0); }
const sidIdx = args.indexOf('--session-id');
const sid = sidIdx >= 0 ? args[sidIdx + 1] : 'session-test-42';
const prompt = fs.readFileSync(0, 'utf8').trim();
console.error('dsh: reasoning: thinking about ' + prompt);
console.log(JSON.stringify({ type: 'session', sessionId: sid }));
console.log(JSON.stringify({ type: 'text_delta', delta: 'Echo: ' + prompt }));
`,
      { mode: 0o755 }
    )
    const turn = await runHeadlessChatTurn({
      prompt: 'Hallo DSH',
      cwd: tmp,
      dshBinary: fakeDsh,
      allowNpx: false
    })
    assert.equal(turn.ok, true)
    assert.equal(turn.sessionId, 'session-test-42')
    assert.equal(turn.answer, 'Echo: Hallo DSH')
    assert.match(turn.reasoning, /thinking about Hallo DSH/)
  } finally {
    await fs.rm(tmp, { recursive: true, force: true })
  }
})
