import { mkdtempSync, rmSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { writeCodexStateDbBackfillStatus } from '../codex/history/index/codex-state-db-test-fixture'
import { inProcessWorker } from '../worker-threads/in-process-worker.test-fixture'
import { ForeignSqliteReaderClient } from './foreign-sqlite-reader-client'
import { handleForeignSqliteReaderRequest } from './foreign-sqlite-reader-dispatch'
import type { ForeignSqliteReaderRequest } from './foreign-sqlite-reader-protocol'

const WSL_HOME = '\\\\wsl.localhost\\Ubuntu\\home\\me\\.codex'

let hostHome: string
let client: ForeignSqliteReaderClient
beforeEach(() => {
  hostHome = mkdtempSync(join(tmpdir(), 'codex-state-db-lanes-'))
  writeCodexStateDbBackfillStatus(hostHome, 'complete')
  const worker = inProcessWorker<ForeignSqliteReaderRequest>(handleForeignSqliteReaderRequest)
  // A WSL read stuck on a saturated 9P never answers.
  worker.controls.hangsOn = (request) =>
    request.kind === 'codexStateDbBackfill' && request.codexHomePath === WSL_HOME
  client = new ForeignSqliteReaderClient({ workerFactory: worker.factory, log: () => {} })
})
afterEach(() => {
  client.dispose()
  rmSync(hostHome, { recursive: true, force: true })
})

const request = (codexHomePath: string) => ({
  codexHomePath,
  sqliteHomeEnv: null,
  countSessions: true
})

describe('Codex state DB reader lanes', () => {
  it('answers a host home while a WSL read hangs', async () => {
    const hung = client.readCodexStateDbBackfill(request(WSL_HOME), 0)
    await expect(client.readCodexStateDbBackfill(request(hostHome), 0)).resolves.toMatchObject({
      status: { kind: 'complete' },
      pending: 'not-pending'
    })
    client.dispose()
    await expect(hung).resolves.toBeNull()
  })
})

it('separates concurrent rollout reads by account home, sqlite home and thread', async () => {
  const threadId = '00000000-0000-7000-8000-000000000001'
  const other = '00000000-0000-7000-8000-000000000002'
  const suffix = `2026/10/30/rollout-2026-10-30T16-06-51-${threadId}_${other}.jsonl`
  const db = new DatabaseSync(join(hostHome, 'state_5.sqlite'))
  try {
    db.exec('CREATE TABLE IF NOT EXISTS threads (id TEXT PRIMARY KEY, rollout_path TEXT)')
    db.prepare('INSERT INTO threads (id, rollout_path) VALUES (?, ?)').run(
      threadId,
      join(hostHome, 'sessions', suffix)
    )
  } finally {
    db.close()
  }
  const query = { codexHomePath: hostHome, sqliteHomeEnv: null, threadId }
  const missing = join(hostHome, 'missing')
  expect(
    await Promise.all([
      client.readCodexGoneRunRollout(query),
      client.readCodexGoneRunRollout({ ...query, codexHomePath: missing }),
      client.readCodexGoneRunRollout({ ...query, sqliteHomeEnv: missing }),
      client.readCodexGoneRunRollout({ ...query, threadId: other }),
      client.readCodexGoneRunRollout(query)
    ])
  ).toEqual([
    { status: 'found', suffix },
    { status: 'absent' },
    { status: 'absent' },
    { status: 'absent' },
    { status: 'found', suffix }
  ])
})
