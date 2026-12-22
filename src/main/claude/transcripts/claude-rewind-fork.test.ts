import { mockClaudeSlots } from '../../claude-accounts/runtime-auth/claude-slots.test-fixture'
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import type { AgentSessionRecord } from '../../../shared/agent-session/lifecycle/agent-session-record'
import { claudeRecord } from '../../native-chat/agent-session-wire/recovery/testing/structured-agent-session-restart-resume.test-fixture'
import { installClaudeProfileRouter } from '../../claude-accounts/profiles/routing/claude-profile-installed-router'
import type { ClaudeProfileRouter } from '../../claude-accounts/profiles/routing/claude-profile-router'
import {
  claudeLastLaunchedHome,
  claudeLaunchResumesTranscript
} from '../structured/launch/claude-structured-launch-home'
import { claudeForkForRewind } from './claude-rewind-fork'

const SOURCE = '11111111-1111-4111-8111-111111111111'
const BUCKET = '-Users-someone-project'
let root = ''

afterEach(async () => {
  installClaudeProfileRouter(undefined)
  await rm(root, { recursive: true, force: true })
})

function row(type: 'user' | 'assistant', uuid: string, parentUuid: string | null) {
  return {
    type,
    uuid,
    parentUuid,
    sessionId: SOURCE,
    isSidechain: false,
    cwd: '/Users/someone/project',
    timestamp: '2026-12-11T17:00:00.000Z',
    message:
      type === 'user'
        ? { role: 'user', content: uuid }
        : { id: `msg_${uuid}`, role: 'assistant', content: [{ type: 'text', text: uuid }] }
  }
}

it('writes a rewind fork where the chat last launched, so its next launch can resume it', async () => {
  root = await mkdtemp(join(tmpdir(), 'orca-claude-rewind-'))
  const startHome = join(root, 'claude-profiles', 'account', 'home')
  const systemHome = join(root, 'system-claude')
  await mkdir(join(startHome, 'projects'), { recursive: true })
  await mkdir(join(systemHome, 'projects', BUCKET), { recursive: true })
  const rows = [row('user', 'u1', null), row('assistant', 'a1', 'u1'), row('user', 'u2', 'a1')]
  await writeFile(
    join(systemHome, 'projects', BUCKET, `${SOURCE}.jsonl`),
    `${rows.map((value) => JSON.stringify(value)).join('\n')}\n`
  )
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: rewind and the launch check read only these two homes.
  const router = {
    accountHomes: () => [startHome],
    systemDefaultHome: () => systemHome
  } as unknown as ClaudeProfileRouter
  installClaudeProfileRouter(router)
  // Started under a managed account, then launched under the system default it routes to now.
  const record: AgentSessionRecord = {
    ...claudeRecord('u2', SOURCE),
    accountHome: { variable: 'CLAUDE_CONFIG_DIR', path: startHome },
    launchedAccount: { fence: 2, accountHome: { variable: 'CLAUDE_CONFIG_DIR', path: systemHome } }
  }

  const result = await claudeForkForRewind({
    record,
    beforeMessage: { sessionId: SOURCE, uuid: 'u2' },
    rewindOperationId: 'rewind-1'
  })

  if (!result.ok) {
    throw new Error(`rewind refused: ${result.reason}`)
  }
  await expect(
    claudeLaunchResumesTranscript({
      router,
      leafUuid: 'a1',
      providerSessionId: result.fork.sessionId,
      claudeConfigDir: systemHome,
      recordHome: startHome
    })
  ).resolves.toBe(true)

  // If the system default later moves, the fork in the last-launched home is still refused.
  const movedHome = join(root, 'moved-system-claude')
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the launch check reads only these two homes.
  const movedRouter = {
    accountHomes: () => [startHome],
    systemDefaultHome: () => movedHome
  } as unknown as ClaudeProfileRouter
  await expect(
    claudeLaunchResumesTranscript({
      router: movedRouter,
      leafUuid: 'a1',
      providerSessionId: result.fork.sessionId,
      claudeConfigDir: movedHome,
      recordHome: startHome,
      launchedHome: claudeLastLaunchedHome(record)
    })
  ).rejects.toMatchObject({ reason: 'historyInOtherAccount' })
})

it.each([true, false])(
  'rewinds only inside the new binding before its first launch (Work=%s)',
  async (useWork) => {
    root = await mkdtemp(join(tmpdir(), 'rewind-slot-'))
    const { ny, work } = mockClaudeSlots(root)
    const [home, old] = useWork ? [work, ny] : [ny, work]
    const bucket = (dir: string) => join(dir, 'projects', BUCKET)
    const file = (dir: string) => join(bucket(dir), `${SOURCE}.jsonl`)
    const seed = async (dir: string) => {
      await mkdir(bucket(dir), { recursive: true })
      const rows = [row('user', 'u1', null), row('assistant', 'a1', 'u1'), row('user', 'u2', 'a1')]
      await writeFile(
        file(dir),
        `${rows.map((r) => JSON.stringify({ ...r, cwd: dir })).join('\n')}\n`
      )
    }
    const rewind = (path: string) =>
      claudeForkForRewind({
        record: {
          ...claudeRecord('u2', SOURCE),
          accountHome: { variable: 'CLAUDE_CONFIG_DIR', path },
          launchedAccount: { fence: 2, accountHome: { variable: 'CLAUDE_CONFIG_DIR', path: old } }
        },
        beforeMessage: { sessionId: SOURCE, uuid: 'u2' },
        rewindOperationId: 'switch'
      })
    await seed(old)
    const original = await readFile(file(old), 'utf8')
    expect(await rewind(home)).toEqual({ ok: false, reason: 'invalid-target' })
    expect(await rewind(join(root, '.claude'))).toEqual({ ok: false, reason: 'invalid-target' })
    await seed(home)
    const result = await rewind(home)
    if (!result.ok) {
      throw new Error(result.reason)
    }
    expect(await readFile(join(bucket(home), `${result.fork.sessionId}.jsonl`), 'utf8')).toContain(
      home
    )
    expect(await readdir(bucket(old))).toEqual([`${SOURCE}.jsonl`])
    expect(await readFile(file(old), 'utf8')).toBe(original)
  }
)
