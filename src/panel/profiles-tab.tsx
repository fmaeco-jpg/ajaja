// Profiles tab: DSH profile discovery, cross-platform start/stop/logs/TUI, ACP & MCP snippets.

import {
  Badge,
  Button,
  Card,
  Code,
  CodeView,
  EmptyState,
  IconButton,
  plugin,
  read,
  Row,
  set,
  shell,
  Stack,
  Text
} from 'orca'
import { busyAction, profileLogs, runAction, snapshot, tr } from './state'

export function ProfilesTab() {
  const snap = read(snapshot)
  if (!snap) return null
  const profiles = snap.runtime.profiles
  const logs = read(profileLogs)
  const isBusy = read(busyAction) !== null
  const focusedWsId = snap.focusedWorkspace?.workspaceId ?? null

  return (
    <Stack gap="md">
      <Row justify="between" align="center">
        <Text weight="semibold">{tr('profilesTitle')}</Text>
        <Button
          size="sm"
          variant="ghost"
          icon="stop"
          disabled={isBusy || !profiles.some((p) => p.running)}
          onPress={() =>
            void runAction('stopAll', async () => {
              await plugin.request('profile.stopAll', {})
            })
          }
        >
          {tr('profileStopAll')}
        </Button>
      </Row>

      {profiles.length === 0 ? (
        <EmptyState title={tr('profilesEmpty')} description={snap.runtime.dshHome} icon="folder" />
      ) : (
        <Stack gap="sm">
          {profiles.map((prof) => (
            <Card key={prof.name} title={prof.name} description={prof.dir || undefined}>
              <Stack gap="xs">
                <Row justify="between" align="center" wrap>
                  <Row gap="xs" align="center">
                    <Badge tone={prof.running ? 'success' : 'neutral'}>
                      {prof.running ? tr('profileRunning') : tr('profileIdle')}
                    </Badge>
                    {prof.mode ? <Badge tone="accent">{prof.mode}</Badge> : null}
                  </Row>
                  <Row gap="xs" wrap>
                    {prof.running && prof.url ? (
                      <IconButton
                        icon="open-external"
                        label={tr('openBrowser')}
                        variant="ghost"
                        onPress={() => void shell.openExternal(prof.url!)}
                      />
                    ) : null}
                    <Button
                      size="sm"
                      variant={prof.running ? 'outline' : 'solid'}
                      icon={prof.running ? 'stop' : 'play'}
                      disabled={isBusy}
                      onPress={() =>
                        void runAction(`prof-${prof.name}`, async () => {
                          if (prof.running) {
                            await plugin.request('profile.stop', {
                              profile: prof.name,
                              workspaceId: focusedWsId
                            })
                          } else {
                            await plugin.request('profile.start', {
                              profile: prof.name,
                              workspaceId: focusedWsId
                            })
                          }
                        })
                      }
                    >
                      {prof.running ? tr('profileStop') : tr('profileStart')}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      icon="file-text"
                      onPress={() =>
                        void runAction(`logs-${prof.name}`, async () => {
                          const res = await plugin.request('profile.logs', {
                            profile: prof.name,
                            workspaceId: focusedWsId,
                            lines: 80
                          })
                          set(profileLogs, { profile: prof.name, ...res })
                        })
                      }
                    >
                      {tr('profileLogs')}
                    </Button>
                    {focusedWsId ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        icon="terminal"
                        disabled={isBusy}
                        onPress={() =>
                          void runAction(`tui-${prof.name}`, async () => {
                            await plugin.request('profile.launchTui', {
                              profile: prof.name,
                              workspaceId: focusedWsId
                            })
                          })
                        }
                      >
                        {tr('profileLaunchTui')}
                      </Button>
                    ) : null}
                  </Row>
                </Row>
                {prof.url ? (
                  <Text size="xs" tone="accent">
                    {prof.url}
                  </Text>
                ) : null}
                {prof.lastError ? (
                  <Text size="xs" tone="danger">
                    {prof.lastError}
                  </Text>
                ) : null}
                <Text size="xs" muted>
                  {tr('profilePlugins')}: {prof.plugins.length > 0 ? prof.plugins.join(', ') : '—'}
                </Text>
                {prof.providers.length > 0 ? (
                  <Text size="xs" muted>
                    {tr('profileProviders')}: {prof.providers.join(', ')}
                  </Text>
                ) : null}
              </Stack>
            </Card>
          ))}
        </Stack>
      )}

      {logs ? (
        <Card title={`Logs: ${logs.profile}`} description={logs.logPath ?? undefined}>
          <Stack gap="xs">
            <CodeView
              code={logs.lines.length > 0 ? logs.lines.join('\n') : '(no logs yet)'}
              label={`Logs for ${logs.profile}`}
              wrap
              maxHeight="sm"
            />
            <Row justify="end">
              <Button size="sm" variant="ghost" onPress={() => set(profileLogs, null)}>
                {tr('close')}
              </Button>
            </Row>
          </Stack>
        </Card>
      ) : null}

      <Card title={tr('acpTitle')}>
        <Stack gap="xs">
          <Text size="xs" muted>
            {tr('acpDesc')} {snap.runtime.acpRecommendedProfile ?? 'acp'}
          </Text>
          <Code block>{snap.runtime.acpSnippet}</Code>
        </Stack>
      </Card>

      <Card title={tr('mcpTitle')}>
        <Stack gap="xs">
          <Text size="xs" muted>
            {tr('mcpDesc')}
          </Text>
          <Code block>{snap.runtime.mcpSnippet}</Code>
        </Stack>
      </Card>
    </Stack>
  )
}
