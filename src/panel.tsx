// Root TSX Components panel for DSH Orchestrator (zero build step in Orca >= 1.4.246).

import {
  Badge,
  Callout,
  Heading,
  IconButton,
  on,
  plugin,
  read,
  Row,
  set,
  Spinner,
  Stack,
  Tab,
  Tabs,
  Text,
  type PanelContext
} from 'orca'
import { ChatTab } from './panel/chat-tab'
import { CockpitTab } from './panel/cockpit-tab'
import { IdeasTab } from './panel/ideas-tab'
import { OrchestratorTab } from './panel/orchestrator-tab'
import { ProfilesTab } from './panel/profiles-tab'
import { SelfExtendTab } from './panel/self-extend-tab'
import {
  activeTab,
  errorMsg,
  infoMsg,
  loadState,
  loading,
  pendingExtensions,
  snapshot,
  syncLocaleToWorker,
  tr
} from './panel/state'

export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push(
    plugin.on('state.updated', () => {
      void loadState(false)
    }),
    plugin.on('extension.changed', () => {
      void loadState(false)
    }),
    plugin.on('idea.added', () => {
      void loadState(false)
    }),
    plugin.on('mobile.changed', () => {
      void loadState(false)
    }),
    on('workspace.changed', () => {
      void loadState(false)
    }),
    on('agent.status.changed', () => {
      void loadState(false)
    })
  )
  void syncLocaleToWorker().then(() => loadState(true))
}

export default function Panel() {
  const snap = read(snapshot)
  const err = read(errorMsg)
  const info = read(infoMsg)
  const pending = read(pendingExtensions).length

  return (
    <Stack gap="md">
      <Row justify="between" align="center">
        <Stack gap="none">
          <Heading level={1}>{tr('appTitle')}</Heading>
          <Text size="xs" muted>
            {tr('appSubtitle')}
          </Text>
        </Stack>
        <Row gap="xs" align="center">
          {pending > 0 ? <Badge tone="warning">{pending}</Badge> : null}
          <IconButton
            icon="refresh"
            label={tr('refresh')}
            variant="ghost"
            onPress={() => void loadState(true)}
          />
        </Row>
      </Row>

      {err ? (
        <Callout tone="danger" title="Error" icon="error">
          {err}
        </Callout>
      ) : null}

      {info ? (
        <Callout tone="success" title="OK" icon="check">
          {info}
        </Callout>
      ) : null}

      {!snap && read(loading) ? (
        <Row gap="sm" align="center">
          <Spinner label={tr('loading')} />
          <Text size="sm" muted>
            {tr('loading')}
          </Text>
        </Row>
      ) : (
        <Tabs
          label={tr('appTitle')}
          value={read(activeTab)}
          onChange={(val) => set(activeTab, val)}
        >
          <Tab value="chat" label={tr('tabChat')} icon="message-square">
            <ChatTab />
          </Tab>
          <Tab value="cockpit" label={tr('tabCockpit')} icon="gauge">
            <CockpitTab />
          </Tab>
          <Tab value="profiles" label={tr('tabProfiles')} icon="layers">
            <ProfilesTab />
          </Tab>
          <Tab value="orchestrator" label={tr('tabOrchestrator')} icon="rocket">
            <OrchestratorTab />
          </Tab>
          <Tab value="self-extend" label={tr('tabSelfExtend')} icon="blocks">
            <SelfExtendTab />
          </Tab>
          <Tab value="ideas" label={tr('tabIdeas')} icon="lightbulb">
            <IdeasTab />
          </Tab>
        </Tabs>
      )}
    </Stack>
  )
}
