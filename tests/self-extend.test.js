import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import {
  activateExtensionOnDisk,
  createExtensionDraft,
  reviseExtensionRecord,
  rollbackExtensionOnDisk,
  scanExtensionFiles
} from '../src/worker/self-extend.js'

test('createExtensionDraft generates valid artifacts for all 5 extension kinds', () => {
  for (const kind of ['dsh-plugin', 'skill', 'rule', 'automation', 'orca-panel']) {
    const draft = createExtensionDraft({
      name: `Test ${kind}`,
      kind,
      instruction: 'Organize code review checks cleanly.',
      projectName: 'ajaja'
    })
    assert.equal(draft.status, 'pending_approval')
    assert.equal(draft.validation.ok, true, `${kind} should pass validation`)
    assert.ok(draft.files.length >= 1)
    assert.match(draft.hash, /^[a-f0-9]{64}$/)
  }
})

test('scanExtensionFiles rejects unsafe paths, eval, secrets and broken JSON', () => {
  const res = scanExtensionFiles(
    [
      { path: '../escape.js', content: 'console.log(1)' },
      { path: 'bad.js', content: 'const x = eval("1+1"); const k = "sk-1234567890abcdefghijklmno";' },
      { path: 'broken.json', content: '{invalid' }
    ],
    'dsh-plugin'
  )
  assert.equal(res.ok, false)
  const codes = new Set(res.findings.map((f) => f.code))
  assert.ok(codes.has('unsafe-path'))
  assert.ok(codes.has('dynamic-eval'))
  assert.ok(codes.has('hardcoded-secret'))
  assert.ok(codes.has('invalid-json'))
})

test('draft -> approve -> revise -> rollback lifecycle writes and restores versioned files', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-ext-'))
  try {
    const projectDir = path.join(tmp, 'project')
    await fs.mkdir(projectDir, { recursive: true })

    const v1 = createExtensionDraft({
      name: 'Release Checklist',
      kind: 'skill',
      instruction: 'Version one checklist instructions.',
      projectName: 'demo',
      projectPath: projectDir
    })
    const act1 = await activateExtensionOnDisk({
      extensionRoot: tmp,
      record: v1,
      installIntoProject: true
    })
    assert.ok(act1.targetPath.includes('project'))
    const skillPath = path.join(projectDir, '.agents', 'skills', 'release-checklist', 'SKILL.md')
    const skillContent = await fs.readFile(skillPath, 'utf8')
    assert.match(skillContent, /Version one checklist/)

    const v2 = reviseExtensionRecord(
      { ...v1, status: 'active', targetPath: act1.targetPath },
      'Version two updated checklist.'
    )
    assert.equal(v2.version, '0.1.1')
    assert.equal(v2.status, 'pending_approval')
    assert.equal(v2.revisions.length, 2)

    await activateExtensionOnDisk({ extensionRoot: tmp, record: v2, installIntoProject: false })

    const rolled = await rollbackExtensionOnDisk({ extensionRoot: tmp, record: v2 })
    assert.equal(rolled.status, 'rolled_back')
    assert.equal(rolled.version, '0.1.0')
    assert.match(rolled.files[0].content, /Version one checklist/)
  } finally {
    await fs.rm(tmp, { recursive: true, force: true })
  }
})
