// Ideas inbox & Activity/Hook audit log tab.

import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  plugin,
  read,
  RelativeTime,
  Row,
  Select,
  set,
  Stack,
  Text,
  Textarea
} from 'orca'
import { kindLabel } from '../shared/i18n.js'
import type { ExtensionKind } from '../protocol'
import {
  busyAction,
  ideaInstruction,
  ideaKind,
  ideaTitle,
  locale,
  runAction,
  snapshot,
  tr
} from './state'

export function IdeasTab() {
  const snap = read(snapshot)
  if (!snap) return null
  const lang = read(locale)
  const isBusy = read(busyAction) !== null
  const focusedWs = snap.focusedWorkspace
  const activeProject = focusedWs
    ? snap.workspaces.find((w) => w.id === focusedWs.workspaceId)
    : undefined

  return (
    <Stack gap="md">
      <Card title={tr('ideasTitle')}>
        <Stack gap="sm">
          <Input
            label={tr('ideaTitleLabel')}
            value={read(ideaTitle)}
            placeholder={tr('ideaTitlePlaceholder')}
            onChange={(val) => set(ideaTitle, val)}
          />
          <Select
            label={tr('extKindLabel')}
            value={read(ideaKind)}
            options={[
              { value: 'dsh-plugin', label: kindLabel(lang, 'dsh-plugin') },
              { value: 'skill', label: kindLabel(lang, 'skill') },
              { value: 'rule', label: kindLabel(lang, 'rule') },
              { value: 'automation', label: kindLabel(lang, 'automation') },
              { value: 'orca-panel', label: kindLabel(lang, 'orca-panel') }
            ]}
            onChange={(val) => set(ideaKind, val as ExtensionKind)}
          />
          <Textarea
            label={tr('extInstructionLabel')}
            value={read(ideaInstruction)}
            placeholder={tr('extInstructionPlaceholder')}
            rows={2}
            onChange={(val) => set(ideaInstruction, val)}
          />
          <Row justify="end">
            <Button
              variant="solid"
              icon="add"
              disabled={isBusy || !read(ideaTitle).trim() || !read(ideaInstruction).trim()}
              onPress={() =>
                void runAction('add-idea', async () => {
                  await plugin.request('ideas.add', {
                    title: read(ideaTitle).trim(),
                    instruction: read(ideaInstruction).trim(),
                    kind: read(ideaKind),
                    projectId: activeProject?.projectId ?? null,
                    projectName: activeProject?.project ?? activeProject?.name ?? null,
                    projectPath: activeProject?.isRemote ? null : activeProject?.path ?? null,
                    source: 'panel'
                  })
                  set(ideaTitle, '')
                  set(ideaInstruction, '')
                })
              }
            >
              {tr('ideaAdd')}
            </Button>
          </Row>
        </Stack>
      </Card>

      {snap.ideas.length === 0 ? (
        <EmptyState title={tr('ideasEmpty')} icon="lightbulb" />
      ) : (
        <Stack gap="xs">
          {snap.ideas.map((idea) => (
            <Card key={idea.id} title={idea.title} description={`${kindLabel(lang, idea.kind)} · ${idea.source}`}>
              <Stack gap="xs">
                <Text size="sm">{idea.instruction}</Text>
                <Row justify="between" align="center" wrap>
                  <Badge tone={idea.status === 'drafted' ? 'success' : 'accent'}>
                    {idea.status}
                  </Badge>
                  <Row gap="xs">
                    {idea.status === 'open' ? (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={isBusy}
                        onPress={() =>
                          void runAction(`idea-draft-${idea.id}`, async () => {
                            await plugin.request('ideas.toDraft', { id: idea.id })
                          })
                        }
                      >
                        {tr('ideaToDraft')}
                      </Button>
                    ) : null}
                    <Button
                      size="sm"
                      variant="ghost"
                      tone="danger"
                      disabled={isBusy}
                      onPress={() =>
                        void runAction(`idea-del-${idea.id}`, async () => {
                          await plugin.request('ideas.delete', { id: idea.id })
                        })
                      }
                    >
                      {tr('delete')}
                    </Button>
                  </Row>
                </Row>
              </Stack>
            </Card>
          ))}
        </Stack>
      )}

      <Card title={tr('auditTitle')}>
        <Stack gap="xs">
          <Row justify="end">
            <Button
              size="sm"
              variant="ghost"
              disabled={isBusy || snap.auditLog.length === 0}
              onPress={() =>
                void runAction('clear-audit', async () => {
                  await plugin.request('audit.clear', {})
                })
              }
            >
              {tr('auditClear')}
            </Button>
          </Row>
          {snap.auditLog.length === 0 ? (
            <Text size="xs" muted>
              {tr('auditEmpty')}
            </Text>
          ) : (
            <Stack gap="xs">
              {snap.auditLog.slice(0, 25).map((entry) => (
                <Row key={entry.id} justify="between" align="start" gap="xs">
                  <Stack gap="none">
                    <Text
                      size="xs"
                      weight="medium"
                      tone={
                        entry.level === 'error'
                          ? 'danger'
                          : entry.level === 'warn'
                            ? 'warning'
                            : 'neutral'
                      }
                    >
                      [{entry.source}] {entry.action}
                    </Text>
                    <Text size="xs" muted>
                      {entry.detail}
                    </Text>
                  </Stack>
                  <Text size="xs" muted>
                    <RelativeTime at={entry.at} format="short" />
                  </Text>
                </Row>
              ))}
            </Stack>
          )}
        </Stack>
      </Card>
    </Stack>
  )
}
