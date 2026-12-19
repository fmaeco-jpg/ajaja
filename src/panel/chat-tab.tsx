// Native DeepSeek Harness Chat tab: launches `dsh --profile web` and sends turns via `dsh --profile headless --json`.

import {
  Badge,
  Button,
  Callout,
  Card,
  Code,
  Collapsible,
  EmptyState,
  plugin,
  read,
  Row,
  set,
  shell,
  Stack,
  Text,
  Textarea
} from 'orca'
import { busyAction, chatDraft, runAction, snapshot, tr } from './state'

export function ChatTab() {
  const snap = read(snapshot)
  if (!snap) return null

  const chat = snap.chat ?? {
    sessionId: null,
    messages: [],
    busy: false,
    nodeCompatible: false,
    requiredNodeRange: '^24.22.3 || >=26.13.1',
    dshFound: Boolean(snap.runtime.binaries.dsh?.found),
    npxFound: Boolean(snap.runtime.binaries.npx?.found),
    webUrl: null,
    webRunning: false
  }
  const busy = Boolean(read(busyAction)) || chat.busy
  const draft = read(chatDraft)

  return (
    <Stack gap="md">
      <Card
        title={tr('chatTitle')}
        description={tr('chatSubtitle')}
        actions={
          <Badge tone={chat.webRunning ? 'success' : chat.dshFound ? 'info' : 'warning'}>
            {chat.webRunning ? tr('chatWebReady') : tr('chatWebIdle')}
          </Badge>
        }
      >
        <Stack gap="sm">
          {!chat.dshFound ? (
            <Callout tone="warning" title={tr('chatMissingCliTitle')} icon="alert-triangle">
              <Stack gap="xs">
                <Text size="xs">{tr('chatMissingCliBody')}</Text>
                <Code>npx @deepseek-ai/dsh web</Code>
              </Stack>
            </Callout>
          ) : null}

          {!chat.nodeCompatible ? (
            <Callout tone="warning" title={tr('chatNodeWarnTitle')} icon="info">
              <Text size="xs">
                {tr('chatNodeWarnBody')} ({snap.runtime.binaries.node.version ?? 'unknown'})
              </Text>
            </Callout>
          ) : null}

          <Row gap="xs" wrap>
            {chat.webRunning && chat.webUrl ? (
              <>
                <Button
                  size="sm"
                  variant="primary"
                  icon="external-link"
                  onPress={() => void shell.openExternal(chat.webUrl!)}
                >
                  {tr('chatOpenWebRunning')}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  icon="square"
                  disabled={busy}
                  onPress={() =>
                    void runAction('chat.stopWeb', async () => {
                      await plugin.request('profile.stop', { profile: 'web' })
                    })
                  }
                >
                  {tr('chatStopWeb')}
                </Button>
              </>
            ) : (
              <Button
                size="sm"
                variant="primary"
                icon="play"
                disabled={busy}
                onPress={() =>
                  void runAction('chat.openWeb', async () => {
                    const host = await plugin.request('dshWeb.ensure', {})
                    if (host.url) {
                      await shell.openExternal(host.url)
                    } else if (host.lastError) {
                      throw new Error(host.lastError)
                    }
                  })
                }
              >
                {tr('chatOpenWeb')}
              </Button>
            )}

            <Button
              size="sm"
              variant="ghost"
              icon="rotate-ccw"
              disabled={busy}
              onPress={() =>
                void runAction('chat.reset', async () => {
                  await plugin.request('chat.reset', {})
                })
              }
            >
              {tr('chatNewSession')}
            </Button>
          </Row>

          {chat.webUrl ? <Code>{chat.webUrl}</Code> : null}

          <Row gap="xs" align="center">
            <Text size="xs" muted>
              {tr('chatSessionLabel')}:
            </Text>
            <Code>{chat.sessionId || 'new'}</Code>
          </Row>
        </Stack>
      </Card>

      <Stack gap="xs">
        {chat.messages.length === 0 ? (
          <EmptyState
            icon="message-square"
            title={tr('chatTitle')}
            description={tr('chatEmpty')}
          />
        ) : (
          chat.messages.map((m) => (
            <Card
              key={m.id}
              title={
                m.role === 'user'
                  ? 'Du / You'
                  : m.role === 'error'
                    ? 'DSH Error'
                    : 'DeepSeek Harness'
              }
              actions={
                <Badge tone={m.role === 'error' ? 'danger' : m.role === 'user' ? 'info' : 'success'}>
                  {m.role}
                </Badge>
              }
            >
              <Stack gap="xs">
                <Text size="sm">{m.text}</Text>
                {m.reasoning ? (
                  <Collapsible title={tr('chatReasoning')} defaultOpen={false}>
                    <Text size="xs" muted>
                      {m.reasoning}
                    </Text>
                  </Collapsible>
                ) : null}
              </Stack>
            </Card>
          ))
        )}
      </Stack>

      <Card>
        <Stack gap="sm">
          <Textarea
            label={tr('chatTitle')}
            placeholder={tr('chatPlaceholder')}
            value={draft}
            rows={3}
            onChange={(val) => set(chatDraft, val)}
          />
          <Row justify="end">
            <Button
              size="sm"
              variant="primary"
              icon="send"
              disabled={busy || !draft.trim()}
              onPress={() => {
                const prompt = draft.trim()
                if (!prompt) return
                set(chatDraft, '')
                void runAction('chat.send', async () => {
                  await plugin.request('chat.send', {
                    prompt,
                    workspaceId: snap.focusedWorkspace?.workspaceId ?? null
                  })
                })
              }}
            >
              {busy ? tr('chatSending') : tr('chatSend')}
            </Button>
          </Row>
        </Stack>
      </Card>
    </Stack>
  )
}
