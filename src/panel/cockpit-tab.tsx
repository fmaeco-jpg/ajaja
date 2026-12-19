// Cockpit tab: runtime health, KPIs, active workspace, agents and mobile/Android bridge.

import {
  Badge,
  Box,
  Button,
  Callout,
  Card,
  Code,
  Grid,
  KeyValue,
  read,
  Row,
  set,
  Stack,
  Text
} from 'orca'
import {
  activeExtensions,
  busyAction,
  loadState,
  pairingInfo,
  pendingExtensions,
  runAction,
  runningProfiles,
  snapshot,
  tr
} from './state'
import { plugin } from 'orca'

export function CockpitTab() {
  const snap = read(snapshot)
  if (!snap) return null
  const doctor = snap.runtime.doctor
  const mobile = snap.runtime.mobile
  const pairing = read(pairingInfo)
  const isBusy = read(busyAction) !== null

  const doctorTone = !doctor.ok
    ? 'danger'
    : doctor.checks.some((c) => c.status === 'warn')
      ? 'warning'
      : 'success'
  const doctorLabel = !doctor.ok
    ? tr('doctorError')
    : doctor.checks.some((c) => c.status === 'warn')
      ? tr('doctorWarn')
      : tr('doctorOk')

  return (
    <Stack gap="md">
      <Grid columns={2} gap="sm">
        <Box border radius="md" padding="sm" background="card" gap="xs">
          <Text size="xs" muted>
            {tr('activeAgents')}
          </Text>
          <Text size="md" weight="semibold">
            {snap.agents.length}
          </Text>
        </Box>
        <Box border radius="md" padding="sm" background="card" gap="xs">
          <Text size="xs" muted>
            {tr('pendingApprovals')}
          </Text>
          <Text size="md" weight="semibold" tone={read(pendingExtensions).length > 0 ? 'warning' : 'neutral'}>
            {read(pendingExtensions).length}
          </Text>
        </Box>
        <Box border radius="md" padding="sm" background="card" gap="xs">
          <Text size="xs" muted>
            {tr('activeExtensions')}
          </Text>
          <Text size="md" weight="semibold" tone={read(activeExtensions).length > 0 ? 'success' : 'neutral'}>
            {read(activeExtensions).length}
          </Text>
        </Box>
        <Box border radius="md" padding="sm" background="card" gap="xs">
          <Text size="xs" muted>
            {tr('runningHosts')}
          </Text>
          <Text size="md" weight="semibold">
            {read(runningProfiles).length}
          </Text>
        </Box>
      </Grid>

      <Card title={tr('focusedWorkspace')}>
        {snap.focusedWorkspace ? (
          <Stack gap="xs">
            <Row justify="between" align="center">
              <Text weight="medium">{snap.focusedWorkspace.displayName}</Text>
              <Badge tone="accent">{snap.focusedWorkspace.branch || 'workspace'}</Badge>
            </Row>
            <Text size="xs" muted>
              {snap.focusedWorkspace.terminals.length} terminals
            </Text>
          </Stack>
        ) : (
          <Text size="sm" muted>
            {tr('noFocusedWorkspace')}
          </Text>
        )}
      </Card>

      <Card title={tr('runtimeTitle')}>
        <Stack gap="sm">
          <Row justify="between" align="center">
            <Badge tone={doctorTone}>{doctorLabel}</Badge>
            <Button
              size="sm"
              variant="outline"
              icon="refresh"
              disabled={isBusy}
              onPress={() =>
                void runAction('doctor', async () => {
                  await plugin.request('runtime.doctor', {})
                })
              }
            >
              {tr('runDoctor')}
            </Button>
          </Row>
          <KeyValue
            label="Checks"
            items={doctor.checks.map((c) => ({
              label: c.name,
              value: c.detail,
              tone: c.status === 'ok' ? 'success' : c.status === 'warn' ? 'warning' : 'danger'
            }))}
          />
          <Text size="xs" muted>
            {snap.runtime.platform} · DSH Home: {snap.runtime.dshHome}
          </Text>
        </Stack>
      </Card>

      <Card title={tr('mobileTitle')}>
        <Stack gap="sm">
          <Row justify="between" align="center">
            <Badge tone={mobile.running ? 'success' : 'neutral'}>
              {mobile.running ? tr('mobileRunning') : tr('mobileStopped')}
            </Badge>
            <Text size="xs" muted>
              {mobile.host === '0.0.0.0' ? tr('mobileLanEnabled') : tr('mobileLocalOnly')}
            </Text>
          </Row>
          <Text size="xs" muted>
            {tr('mobileHint')}
          </Text>
          <Row gap="xs" wrap>
            <Button
              size="sm"
              variant={mobile.running ? 'outline' : 'solid'}
              icon={mobile.running ? 'stop' : 'play'}
              disabled={isBusy}
              onPress={() =>
                void runAction('mobileToggle', async () => {
                  await plugin.request('mobile.toggle', { enabled: !mobile.running })
                  if (!mobile.running) {
                    const info = await plugin.request('mobile.getPairingUrl', {})
                    set(pairingInfo, info)
                  } else {
                    set(pairingInfo, null)
                  }
                })
              }
            >
              {mobile.running ? tr('mobileStop') : tr('mobileStart')}
            </Button>
            {mobile.running ? (
              <Button
                size="sm"
                variant="ghost"
                icon="link"
                disabled={isBusy}
                onPress={() =>
                  void runAction('pairing', async () => {
                    const info = await plugin.request('mobile.getPairingUrl', {})
                    set(pairingInfo, info)
                  })
                }
              >
                Pairing URL
              </Button>
            ) : null}
            {mobile.running ? (
              <Button
                size="sm"
                variant="ghost"
                icon="refresh"
                disabled={isBusy}
                onPress={() =>
                  void runAction('rotate', async () => {
                    await plugin.request('mobile.rotateToken', {})
                    const info = await plugin.request('mobile.getPairingUrl', {})
                    set(pairingInfo, info)
                  })
                }
              >
                {tr('mobileRotate')}
              </Button>
            ) : null}
          </Row>
          {mobile.error ? <Callout tone="danger" title="Bridge error">{mobile.error}</Callout> : null}
          {pairing && pairing.urls.length > 0 ? (
            <Stack gap="xs">
              <Text size="xs" weight="medium">
                Android / Browser Pairing URLs:
              </Text>
              <Code block>{pairing.urls.join('\n')}</Code>
              {pairing.mcpUrl ? (
                <Text size="xs" muted>
                  HTTP MCP: {pairing.mcpUrl}
                </Text>
              ) : null}
            </Stack>
          ) : null}
        </Stack>
      </Card>

      <Row justify="end">
        <Button size="sm" variant="ghost" icon="refresh" onPress={() => void loadState(true)}>
          {tr('refresh')}
        </Button>
      </Row>
    </Stack>
  )
}
