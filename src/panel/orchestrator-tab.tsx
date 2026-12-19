// Orchestrator tab: workspaces, agent matrix, dispatch, session resume, automations & hooks.

import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  KeyValue,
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
import {
  busyAction,
  dispatchAgent,
  dispatchMode,
  dispatchPrompt,
  dispatchTargetId,
  dispatchWorktreeName,
  runAction,
  snapshot,
  tr
} from './state'

export function OrchestratorTab() {
  const snap = read(snapshot)
  if (!snap) return null
  const isBusy = read(busyAction) !== null
  const mode = read(dispatchMode)
  const targetOptions =
    mode === 'new-worktree'
      ? snap.projects.map((p) => ({ value: p.id, label: `${p.name} (${p.hostId ?? 'local'})` }))
      : snap.workspaces.map((w) => ({
          value: w.id,
          label: `${w.name}${w.branch ? ` · ${w.branch}` : ''}`
        }))
  const selectedTarget =
    read(dispatchTargetId) ||
    (mode === 'existing'
      ? snap.focusedWorkspace?.workspaceId || targetOptions[0]?.value || ''
      : targetOptions[0]?.value || '')

  const hookEntries = Object.entries(snap.hookStats ?? {})

  return (
    <Stack gap="md">
      <Card title={tr('dispatchTitle')}>
        <Stack gap="sm">
          <Select
            label="Mode"
            value={mode}
            options={[
              { value: 'existing', label: tr('dispatchModeExisting') },
              { value: 'new-worktree', label: tr('dispatchModeNew') }
            ]}
            onChange={(val) => {
              set(dispatchMode, val === 'new-worktree' ? 'new-worktree' : 'existing')
              set(dispatchTargetId, '')
            }}
          />
          {targetOptions.length > 0 ? (
            <Select
              label={mode === 'new-worktree' ? 'Project' : 'Workspace'}
              value={selectedTarget}
              options={targetOptions}
              onChange={(val) => set(dispatchTargetId, val)}
            />
          ) : null}
          <Row gap="xs" wrap>
            <Input
              label={tr('dispatchAgentLabel')}
              value={read(dispatchAgent)}
              placeholder="dsh, claude, codex"
              onChange={(val) => set(dispatchAgent, val)}
            />
            {mode === 'new-worktree' ? (
              <Input
                label={tr('dispatchWorktreeLabel')}
                value={read(dispatchWorktreeName)}
                placeholder="feat-orchestrator"
                onChange={(val) => set(dispatchWorktreeName, val)}
              />
            ) : null}
          </Row>
          <Textarea
            label={tr('dispatchPromptLabel')}
            value={read(dispatchPrompt)}
            placeholder={tr('dispatchPromptPlaceholder')}
            rows={3}
            onChange={(val) => set(dispatchPrompt, val)}
          />
          <Row justify="end">
            <Button
              variant="solid"
              icon="rocket"
              disabled={isBusy || !read(dispatchPrompt).trim() || !selectedTarget}
              onPress={() =>
                void runAction('dispatch', async () => {
                  const targetProject =
                    mode === 'new-worktree'
                      ? snap.projects.find((p) => p.id === selectedTarget)
                      : undefined
                  await plugin.request('orchestrator.dispatch', {
                    mode,
                    workspaceId: mode === 'existing' ? selectedTarget : undefined,
                    projectId: mode === 'new-worktree' ? selectedTarget : undefined,
                    hostId: targetProject?.hostId ?? undefined,
                    worktreeName: read(dispatchWorktreeName).trim() || undefined,
                    agent: read(dispatchAgent).trim() || 'dsh',
                    prompt: read(dispatchPrompt).trim(),
                    open: true
                  })
                  set(dispatchPrompt, '')
                  set(dispatchWorktreeName, '')
                })
              }
            >
              {tr('dispatchSend')}
            </Button>
          </Row>
        </Stack>
      </Card>

      <Card title={tr('workspacesTitle')}>
        {snap.workspaces.length === 0 ? (
          <EmptyState title={tr('workspacesEmpty')} icon="folder" />
        ) : (
          <Stack gap="xs">
            {snap.workspaces.slice(0, 12).map((ws) => (
              <Row key={ws.id} justify="between" align="center" gap="xs">
                <Stack gap="none">
                  <Text size="sm" weight="medium" truncate>
                    {ws.name}
                  </Text>
                  <Text size="xs" muted truncate>
                    {ws.branch ?? ws.kind} {ws.isRemote ? '· remote' : '· local'}
                  </Text>
                </Stack>
                <Button
                  size="sm"
                  variant="ghost"
                  icon="next"
                  onPress={() =>
                    void runAction(`open-${ws.id}`, async () => {
                      await plugin.request('orchestrator.openWorkspace', { workspaceId: ws.id })
                    })
                  }
                >
                  {tr('openWorkspace')}
                </Button>
              </Row>
            ))}
          </Stack>
        )}
      </Card>

      <Card title={tr('sessionsTitle')}>
        {snap.sessions.length === 0 ? (
          <EmptyState title={tr('sessionsEmpty')} icon="terminal" />
        ) : (
          <Stack gap="xs">
            {snap.sessions.slice(0, 8).map((s) => (
              <Row key={s.sessionId} justify="between" align="center" gap="xs">
                <Stack gap="none">
                  <Text size="sm" truncate>
                    {s.title}
                  </Text>
                  <Text size="xs" muted>
                    {s.agent} · <RelativeTime at={s.updatedAt} format="short" />
                  </Text>
                </Stack>
                {s.workspaceId && !s.running ? (
                  <Button
                    size="sm"
                    variant="outline"
                    icon="play"
                    disabled={isBusy}
                    onPress={() =>
                      void runAction(`resume-${s.sessionId}`, async () => {
                        await plugin.request('orchestrator.resumeSession', {
                          workspaceId: s.workspaceId!,
                          agent: s.agent,
                          sessionId: s.sessionId
                        })
                      })
                    }
                  >
                    {tr('resume')}
                  </Button>
                ) : (
                  <Badge tone={s.running ? 'success' : 'neutral'}>
                    {s.running ? 'live' : s.agent}
                  </Badge>
                )}
              </Row>
            ))}
          </Stack>
        )}
      </Card>

      <Card title={tr('automationsTitle')}>
        {snap.automations.length === 0 ? (
          <EmptyState title={tr('automationsEmpty')} icon="calendar" />
        ) : (
          <Stack gap="xs">
            {snap.automations.map((auto) => (
              <Row key={auto.id} justify="between" align="center" gap="xs">
                <Stack gap="none">
                  <Text size="sm" weight="medium">
                    {auto.name}
                  </Text>
                  <Text size="xs" muted>
                    {auto.agent} · {auto.schedule ?? 'manual'}
                  </Text>
                </Stack>
                <Row gap="xs">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={isBusy}
                    onPress={() =>
                      void runAction(`auto-${auto.id}`, async () => {
                        await plugin.request('automation.toggle', {
                          automationId: auto.id,
                          enabled: !auto.enabled
                        })
                      })
                    }
                  >
                    {auto.enabled ? tr('disable') : tr('enable')}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    tone="danger"
                    disabled={isBusy}
                    onPress={() =>
                      void runAction(`del-auto-${auto.id}`, async () => {
                        await plugin.request('automation.delete', { automationId: auto.id })
                      })
                    }
                  >
                    {tr('delete')}
                  </Button>
                </Row>
              </Row>
            ))}
          </Stack>
        )}
      </Card>

      {hookEntries.length > 0 ? (
        <Card title={tr('hooksTitle')}>
          <KeyValue
            label="Hook counts"
            items={hookEntries.map(([name, stat]) => ({
              label: name,
              value: `${stat.count}${stat.denied ? ` (${stat.denied} ${tr('hooksDenied')})` : ''}`
            }))}
          />
        </Card>
      ) : null}
    </Stack>
  )
}
