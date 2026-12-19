// Self-Extend tab: draft Cordis plugins/skills/rules/automations/Orca panels,
// inspect safety scan + files, approve & activate, revise, reject and rollback.

import {
  Badge,
  Button,
  Callout,
  Card,
  CodeView,
  Collapsible,
  EmptyState,
  Input,
  plugin,
  read,
  Row,
  Select,
  set,
  Stack,
  Text,
  Textarea
} from 'orca'
import { kindLabel, statusLabel } from '../shared/i18n.js'
import type { ExtensionKind } from '../protocol'
import {
  busyAction,
  extInstruction,
  extKind,
  extName,
  extSchedule,
  locale,
  reviseInstruction,
  reviseTargetId,
  runAction,
  snapshot,
  tr
} from './state'

function statusTone(status: string): 'neutral' | 'accent' | 'success' | 'warning' | 'danger' {
  if (status === 'active') return 'success'
  if (status === 'pending_approval' || status === 'draft') return 'warning'
  if (status === 'rejected' || status === 'failed') return 'danger'
  return 'neutral'
}

export function SelfExtendTab() {
  const snap = read(snapshot)
  if (!snap) return null
  const lang = read(locale)
  const isBusy = read(busyAction) !== null
  const currentKind = read(extKind)
  const focusedWs = snap.focusedWorkspace
  const activeProject = focusedWs
    ? snap.workspaces.find((w) => w.id === focusedWs.workspaceId)
    : undefined

  return (
    <Stack gap="md">
      <Callout tone="accent" title={tr('selfExtTitle')} icon="lightbulb">
        {tr('selfExtDesc')}
      </Callout>

      {snap.suggestions.length > 0 ? (
        <Card title={tr('suggestionsTitle')}>
          <Stack gap="xs">
            {snap.suggestions.map((s) => (
              <Row key={s.id} justify="between" align="center" gap="xs">
                <Stack gap="none">
                  <Text size="sm" weight="medium">
                    {s.title}
                  </Text>
                  <Text size="xs" muted>
                    {s.reason}
                  </Text>
                </Stack>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={isBusy}
                  onPress={() =>
                    void runAction(`suggest-${s.id}`, async () => {
                      await plugin.request('extensions.draft', {
                        name: s.title,
                        kind: s.kind,
                        instruction: s.instruction,
                        projectName: activeProject?.project ?? activeProject?.name ?? null,
                        projectPath: activeProject?.isRemote ? null : activeProject?.path ?? null
                      })
                    })
                  }
                >
                  {tr('extGenerate')}
                </Button>
              </Row>
            ))}
          </Stack>
        </Card>
      ) : null}

      <Card title={tr('newDraftTitle')}>
        <Stack gap="sm">
          <Input
            label={tr('extNameLabel')}
            value={read(extName)}
            placeholder={tr('extNamePlaceholder')}
            onChange={(val) => set(extName, val)}
          />
          <Select
            label={tr('extKindLabel')}
            value={currentKind}
            options={[
              { value: 'dsh-plugin', label: kindLabel(lang, 'dsh-plugin') },
              { value: 'skill', label: kindLabel(lang, 'skill') },
              { value: 'rule', label: kindLabel(lang, 'rule') },
              { value: 'automation', label: kindLabel(lang, 'automation') },
              { value: 'orca-panel', label: kindLabel(lang, 'orca-panel') }
            ]}
            onChange={(val) => set(extKind, val as ExtensionKind)}
          />
          {currentKind === 'automation' ? (
            <Input
              label={tr('extScheduleLabel')}
              value={read(extSchedule)}
              placeholder="0 9 * * 1-5"
              onChange={(val) => set(extSchedule, val)}
            />
          ) : null}
          <Textarea
            label={tr('extInstructionLabel')}
            value={read(extInstruction)}
            placeholder={tr('extInstructionPlaceholder')}
            rows={3}
            onChange={(val) => set(extInstruction, val)}
          />
          <Row justify="end">
            <Button
              variant="solid"
              icon="add"
              disabled={isBusy || !read(extName).trim() || !read(extInstruction).trim()}
              onPress={() =>
                void runAction('draft', async () => {
                  await plugin.request('extensions.draft', {
                    name: read(extName).trim(),
                    kind: currentKind,
                    instruction: read(extInstruction).trim(),
                    schedule: currentKind === 'automation' ? read(extSchedule).trim() : undefined,
                    projectName: activeProject?.project ?? activeProject?.name ?? null,
                    projectPath: activeProject?.isRemote ? null : activeProject?.path ?? null
                  })
                  set(extName, '')
                  set(extInstruction, '')
                })
              }
            >
              {tr('extGenerate')}
            </Button>
          </Row>
        </Stack>
      </Card>

      {snap.extensions.length === 0 ? (
        <EmptyState title={tr('extEmpty')} icon="blocks" />
      ) : (
        <Stack gap="sm">
          {snap.extensions.map((ext) => {
            const canApprove =
              ext.validation.ok &&
              (ext.status === 'pending_approval' || ext.status === 'draft' || ext.status === 'rolled_back')
            const isRevising = read(reviseTargetId) === ext.id
            return (
              <Card
                key={ext.id}
                title={ext.name}
                description={`${kindLabel(lang, ext.kind)} · v${ext.version} · ${tr('extScore')} ${ext.validation.score}/100`}
              >
                <Stack gap="sm">
                  <Row justify="between" align="center" wrap>
                    <Row gap="xs">
                      <Badge tone={statusTone(ext.status)}>{statusLabel(lang, ext.status)}</Badge>
                      <Badge tone={ext.validation.ok ? 'success' : 'danger'}>
                        {ext.validation.ok ? 'check OK' : 'check FAIL'}
                      </Badge>
                    </Row>
                    <Text size="xs" muted>
                      {ext.revisions.length} rev · {ext.hash.slice(0, 8)}
                    </Text>
                  </Row>

                  <Text size="sm">{ext.description}</Text>

                  {ext.lastError ? (
                    <Text size="xs" tone="danger">
                      {ext.lastError}
                    </Text>
                  ) : null}

                  {ext.targetPath ? (
                    <Text size="xs" muted>
                      Path: {ext.targetPath}
                    </Text>
                  ) : null}

                  <Collapsible title={tr('extPreviewFiles')}>
                    <Stack gap="xs">
                      {ext.validation.findings.length === 0 ? (
                        <Text size="xs" tone="success">
                          {tr('extNoFindings')}
                        </Text>
                      ) : (
                        ext.validation.findings.map((f, idx) => (
                          <Text
                            key={`${ext.id}-f-${idx}`}
                            size="xs"
                            tone={
                              f.severity === 'error'
                                ? 'danger'
                                : f.severity === 'warn'
                                  ? 'warning'
                                  : 'neutral'
                            }
                          >
                            [{f.severity}] {f.file}: {f.message}
                          </Text>
                        ))
                      )}
                      {ext.files.map((file) => (
                        <CodeView
                          key={`${ext.id}-${file.path}`}
                          label={file.path}
                          code={file.content.slice(0, 8000)}
                          language={
                            file.path.endsWith('.json')
                              ? 'json'
                              : file.path.endsWith('.md')
                                ? 'markdown'
                                : 'javascript'
                          }
                          maxHeight="sm"
                        />
                      ))}
                    </Stack>
                  </Collapsible>

                  {isRevising ? (
                    <Stack gap="xs">
                      <Textarea
                        label={tr('extRevise')}
                        value={read(reviseInstruction)}
                        placeholder={tr('extRevisePlaceholder')}
                        rows={2}
                        onChange={(val) => set(reviseInstruction, val)}
                      />
                      <Row gap="xs" justify="end">
                        <Button
                          size="sm"
                          variant="ghost"
                          onPress={() => {
                            set(reviseTargetId, null)
                            set(reviseInstruction, '')
                          }}
                        >
                          {tr('cancel')}
                        </Button>
                        <Button
                          size="sm"
                          variant="solid"
                          disabled={isBusy || !read(reviseInstruction).trim()}
                          onPress={() =>
                            void runAction(`revise-${ext.id}`, async () => {
                              await plugin.request('extensions.revise', {
                                id: ext.id,
                                instruction: read(reviseInstruction).trim()
                              })
                              set(reviseTargetId, null)
                              set(reviseInstruction, '')
                            })
                          }
                        >
                          {tr('extGenerate')}
                        </Button>
                      </Row>
                    </Stack>
                  ) : null}

                  <Row gap="xs" wrap>
                    {canApprove ? (
                      <Button
                        size="sm"
                        variant="solid"
                        tone="success"
                        icon="check"
                        disabled={isBusy}
                        onPress={() =>
                          void runAction(`approve-${ext.id}`, async () => {
                            await plugin.request('extensions.approve', {
                              id: ext.id,
                              installIntoProject: Boolean(
                                ext.projectPath && (ext.kind === 'skill' || ext.kind === 'rule')
                              )
                            })
                          })
                        }
                      >
                        {tr('extApprove')}
                      </Button>
                    ) : null}
                    {ext.status === 'pending_approval' || ext.status === 'draft' ? (
                      <Button
                        size="sm"
                        variant="outline"
                        tone="danger"
                        icon="close"
                        disabled={isBusy}
                        onPress={() =>
                          void runAction(`reject-${ext.id}`, async () => {
                            await plugin.request('extensions.reject', { id: ext.id })
                          })
                        }
                      >
                        {tr('extReject')}
                      </Button>
                    ) : null}
                    {ext.status === 'active' || ext.revisions.length > 1 ? (
                      <Button
                        size="sm"
                        variant="outline"
                        icon="refresh"
                        disabled={isBusy}
                        onPress={() =>
                          void runAction(`rollback-${ext.id}`, async () => {
                            await plugin.request('extensions.rollback', { id: ext.id })
                          })
                        }
                      >
                        {tr('extRollback')}
                      </Button>
                    ) : null}
                    <Button
                      size="sm"
                      variant="ghost"
                      icon="edit"
                      disabled={isBusy}
                      onPress={() => {
                        set(reviseTargetId, ext.id)
                        set(reviseInstruction, '')
                      }}
                    >
                      {tr('extRevise')}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      tone="danger"
                      icon="delete"
                      disabled={isBusy}
                      onPress={() =>
                        void runAction(`del-${ext.id}`, async () => {
                          await plugin.request('extensions.delete', { id: ext.id })
                        })
                      }
                    >
                      {tr('delete')}
                    </Button>
                  </Row>
                </Stack>
              </Card>
            )
          })}
        </Stack>
      )}
    </Stack>
  )
}
