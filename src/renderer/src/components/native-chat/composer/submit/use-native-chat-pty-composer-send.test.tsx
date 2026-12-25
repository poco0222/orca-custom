// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { pendingSendsAsMessages } from '../../../../../../shared/native-chat/transcript/pending-sends/native-chat-pending-sends'
import { useNativeChatPtyComposerSend } from './use-native-chat-pty-composer-send'

vi.mock('@/components/native-chat/telemetry/native-chat-telemetry', () => ({
  emitNativeChatMessageSent: vi.fn()
}))
vi.mock('../../session/terminal/send/native-chat-runtime-send', async (load) => ({
  ...(await load<object>()),
  sendNativeChatMessage: () => ({}),
  sendNativeChatTypedCommand: () => ({})
}))

afterEach(cleanup)

it.each([
  ['chat', pendingSendsAsMessages([{ id: 'p1', text: 'Why?', sentAt: 1 }])[0]?.id],
  ['command', undefined]
] as const)('reports a sent %s by the id its echo draws under, if any', (classification, id) => {
  const onSubmitted = vi.fn()
  const { result } = renderHook(() =>
    useNativeChatPtyComposerSend({
      agent: 'codex',
      draft: classification === 'chat' ? 'Why?' : '/model',
      draftScopeKey: 'pane:sent-id',
      imageAttachments: [],
      disabled: false,
      isDispatchingSessionOption: false,
      launchDraftResolved: true,
      resolveTarget: () => ({ ptyId: 'pty-1' }),
      readTerminalDraft: () => '',
      onOptimisticSend: () => 'p1',
      classifySend: () => classification,
      onSubmitted,
      sessionOptionsSurface: null,
      terminalTabId: 'tab-1',
      trackPendingSend: vi.fn(),
      setDraft: vi.fn(),
      setCaret: vi.fn(),
      clearSkillOrigin: vi.fn(),
      clearImageAttachments: vi.fn(),
      setNotice: vi.fn()
    })
  )
  act(() => void result.current())
  expect(onSubmitted.mock.calls).toEqual([[id]])
})
