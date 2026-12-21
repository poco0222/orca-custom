import { structuredChatNamingDeps } from '../../runtime/agent-session/naming/structured-chat-naming-runtime'
import { createStructuredAgentSessionLogger } from '../../native-chat/agent-session-wire/host/structured-agent-session-logger'
import { generateOpenAiChatName } from '../../native-chat/conversation-naming/openai-chat-name'
import { closeTestStores, createStore, testState } from '../persistence-test-harness'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

vi.mock('electron', () => ({
  app: { getPath: () => testState.dir },
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (plaintext: string) => Buffer.from(plaintext, 'utf-8'),
    decryptString: (ciphertext: Buffer) => ciphertext.toString('utf-8')
  }
}))

vi.mock('../../telemetry/client', () => ({ track: vi.fn() }))

beforeEach(() => {
  testState.dir = mkdtempSync(join(tmpdir(), 'orca-chat-naming-'))
})

afterEach(async () => {
  await closeTestStores()
  rmSync(testState.dir, { recursive: true, force: true })
})

it('persists a quota pause locally and forgets consent when master naming is disabled', async () => {
  const store = await createStore()
  store.updateSettings({ nativeChatAutoName: true, openAiChatNamingEnabledAt: 123 })
  expect(store.getSettings().openAiChatNamingEnabledAt).toBe(123)
  const deps = structuredChatNamingDeps(
    () => store,
    {
      resolveWorkspace: async () => ({ path: '/repo', executionHostId: 'local' }),
      resolveNamingEnvironment: async () => ({}),
      getAgentEnvResolvers: () => undefined,
      workerTaskTitle: () => null,
      retitleOpenTab: () => {}
    },
    createStructuredAgentSessionLogger()
  )
  const result = await generateOpenAiChatName(
    'Name me',
    () => true,
    async () => 'fake',
    async () => Response.json({ error: { code: 'credit_balance_exhausted' } }, { status: 429 })
  )
  if (result && 'exhausted' in result) {
    deps.pauseOpenAi?.(123)
  }
  expect(store.getSettings().openAiChatNamingEnabledAt).toBe(-1)
  await store.flushPendingOrThrowAsync()
  await closeTestStores()
  const reopened = await createStore()
  expect(reopened.getSettings().openAiChatNamingEnabledAt).toBe(-1)
  reopened.updateSettings({ openAiChatNamingEnabledAt: 456 })
  reopened.updateSettings({ nativeChatAutoName: false })
  reopened.updateSettings({ nativeChatAutoName: true })
  expect(reopened.getSettings().openAiChatNamingEnabledAt).toBe(0)
})
