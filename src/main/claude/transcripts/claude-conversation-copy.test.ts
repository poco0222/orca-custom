import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { installClaudeProfileRouter } from '../../claude-accounts/profiles/routing/claude-profile-installed-router'
import type { ClaudeProfileRouter } from '../../claude-accounts/profiles/routing/claude-profile-router'
import {
  claudeLaunchResumesTranscript,
  resolveClaudeStructuredLaunchHome
} from '../structured/launch/claude-structured-launch-home'
import { inClaudeHome, withDispatchSlot } from '../../claude-accounts/runtime-auth/primary-claude'
import { claudeRecord } from '../../native-chat/agent-session-wire/recovery/testing/structured-agent-session-restart-resume.test-fixture'
import { copyClaudeConversation } from './claude-conversation-copy'

const sessionId = '11111111-1111-4111-8111-111111111111'
const bucket = (home: string) => join(home, 'projects', '-project')
let root: string
let ny: string
let work: string
const keys = ['orcaCustomClaudeDir', 'orcaCustomClaudeLauncher', 'orcaCustomClaudeWork']
const saved = keys.map((key) => Object.getOwnPropertyDescriptor(process, key))

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'orca-copy-'))
  ny = join(root, 'ny')
  work = join(root, 'work')
  for (const home of [ny, work]) {
    await mkdir(bucket(home), { recursive: true })
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: system selection and lookup only.
  const router = {
    selectedProfile: () => null,
    accountHomes: () => [work],
    systemDefaultHome: () => ny
  } as unknown as ClaudeProfileRouter
  installClaudeProfileRouter(router)
})
afterEach(async () => {
  installClaudeProfileRouter(undefined)
  keys.forEach((key, i) => {
    const descriptor = saved[i]
    if (descriptor) {
      Object.defineProperty(process, key, descriptor)
    } else {
      Reflect.deleteProperty(process, key)
    }
  })
  await rm(root, { recursive: true, force: true })
})
async function seed(home: string) {
  const rows = [
    { type: 'user', uuid: 'u1', parentUuid: null, message: { role: 'user', content: home } },
    {
      type: 'assistant',
      uuid: 'a1',
      parentUuid: 'u1',
      message: { id: 'msg_a1', role: 'assistant', content: [{ type: 'text', text: 'done' }] }
    }
  ]
  await writeFile(
    join(bucket(home), `${sessionId}.jsonl`),
    `${rows
      .map((row) =>
        JSON.stringify({
          ...row,
          sessionId,
          isSidechain: false,
          cwd: '/project',
          timestamp: '2026-12-11T17:00:00.000Z'
        })
      )
      .join('\n')}\n`
  )
}
function copy(home: string, source?: string) {
  return copyClaudeConversation({
    ...(source
      ? {
          record: {
            ...claudeRecord('a1', sessionId),
            accountHome: { variable: 'CLAUDE_CONFIG_DIR', path: source }
          }
        }
      : {}),
    identity: {
      agent: 'claude',
      sessionId: 'chat',
      workspaceId: 'workspace',
      hostId: 'local',
      providerHandle: null
    },
    providerSessionId: sessionId,
    accountHome: { variable: 'CLAUDE_CONFIG_DIR', path: home },
    checkpoint: {
      selectedItemId: 'a1',
      settled: true,
      throughMessage: { sessionId, uuid: 'a1' },
      rootMessage: { sessionId, uuid: 'u1' }
    }
  })
}
it.each([true, false])(
  'never reads or writes the opposite slot when Work selected = %s',
  async (selected) => {
    Object.assign(process, {
      orcaCustomClaudeDir: ny,
      orcaCustomClaudeLauncher: join(ny, 'launch'),
      orcaCustomClaudeWork: { dir: work, launcher: join(work, 'launch') }
    })
    const bound = selected ? ny : work
    const other = selected ? work : ny
    await seed(other)
    await withDispatchSlot(selected, async () => {
      await expect(copy(join(root, 'unknown'))).rejects.toThrow(/environment/)
      await expect(copy(bound)).rejects.toThrow(/could not find/)
      expect(await readdir(bucket(bound))).toEqual([])
      await seed(bound)
      await expect(copy(bound, other)).rejects.toThrow(/environment/)
      const fork = await copy(bound, bound)
      const content = await readFile(join(bucket(bound), `${fork.sessionId}.jsonl`), 'utf8')
      const home = await inClaudeHome(bound, () =>
        resolveClaudeStructuredLaunchHome(undefined, {}, bound)
      )
      expect(home).toBe(bound)
      await expect(
        claudeLaunchResumesTranscript({
          router: undefined,
          leafUuid: null,
          providerSessionId: fork.sessionId,
          claudeConfigDir: home,
          recordHome: bound
        })
      ).resolves.toBe(true)
      expect(content).toContain(bound)
      expect(content).not.toContain(other)
      expect(await readdir(bucket(other))).toEqual([`${sessionId}.jsonl`])
    })
  }
)
it('copies a managed transcript to the current system home outside isolation', async () => {
  await seed(work)
  const fork = await copy(work)
  expect(await readFile(join(bucket(ny), `${fork.sessionId}.jsonl`), 'utf8')).toContain(work)
})

it('limits a single isolated installation to the primary home', async () => {
  Object.assign(process, { orcaCustomClaudeDir: ny })
  await seed(work)
  await expect(copy(work)).rejects.toThrow(/could not find/)
  await seed(ny)
  const fork = await copy(work)
  expect(await readFile(join(bucket(ny), `${fork.sessionId}.jsonl`), 'utf8')).toContain(ny)
})
