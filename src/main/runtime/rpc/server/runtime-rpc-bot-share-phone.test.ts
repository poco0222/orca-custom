import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BotSharePhoneCredentialOutbox } from '../../../bots/team-share/bot-share-phone-credentials'
import * as secureWrite from '../../../../shared/secure-storage/secure-file-async-write'
import { withTeamSharingOn } from '../../../bots/team-share/team-sharing-switch.test-fixture'

withTeamSharingOn()

let userDataPath: string
beforeEach(() => {
  userDataPath = mkdtempSync(join(tmpdir(), 'orca-share-phone-'))
})
afterEach(() => {
  rmSync(userDataPath, { recursive: true, force: true })
})

describe('the phone credential outbox', () => {
  it('keeps a removal Orca Cloud refused, and one whose write failed, until a later drain takes it', async () => {
    let answers = false
    const deletes: string[] = []
    const cloud = {
      call: async (path: string) => {
        deletes.push(path)
        return answers
          ? { ok: true as const, value: undefined }
          : { ok: false as const, status: 503, error: null, retryAfterMs: null }
      }
    }
    const outbox = new BotSharePhoneCredentialOutbox(userDataPath, () => cloud)
    const phoneA = { botId: 'bot-1', shareId: 'share-alice', deviceId: 'phone-a' }
    const phoneB = { ...phoneA, deviceId: 'phone-b' }
    await outbox.remove(phoneA)
    await outbox.drain()
    expect(outbox.pending()).toEqual([phoneA])

    // A write that fails leaves the outbox as the disk has it; the retry writes it.
    const write = vi
      .spyOn(secureWrite, 'writeSecureFileAsync')
      .mockRejectedValueOnce(new Error('disk full'))
    await expect(outbox.remove(phoneB)).rejects.toThrow('disk full')
    expect(outbox.pending()).toEqual([phoneA])
    write.mockRestore()
    await outbox.remove(phoneB)
    outbox.stop()

    // Read back after a restart, and drained once Orca Cloud takes them.
    const restarted = new BotSharePhoneCredentialOutbox(userDataPath, () => cloud)
    answers = true
    await restarted.drain()
    restarted.stop()
    expect(restarted.pending()).toEqual([])
    expect(deletes.slice(-2)).toEqual([
      '/v1/connector/bots/bot-1/shares/share-alice/devices/phone-a',
      '/v1/connector/bots/bot-1/shares/share-alice/devices/phone-b'
    ])
  })

  it('skips cloud deletes and retry timers while the team-sharing gate is off', async () => {
    const deletes: string[] = []
    let enabled = false
    const cloud = {
      call: async (path: string) => {
        deletes.push(path)
        enabled = false
        return { ok: false as const, status: 503, error: null, retryAfterMs: null }
      }
    }
    const outbox = new BotSharePhoneCredentialOutbox(
      userDataPath,
      () => cloud,
      () => enabled
    )
    const phoneA = { botId: 'bot-1', shareId: 'share-alice', deviceId: 'phone-a' }
    await outbox.remove(phoneA)
    await outbox.drain()
    expect(deletes).toEqual([])
    expect(outbox.pending()).toEqual([phoneA])

    // Flipping off mid-drain stops further work and never arms a retry timer.
    enabled = true
    await outbox.drain()
    expect(deletes).toHaveLength(1)
    outbox.stop()
  })
})
