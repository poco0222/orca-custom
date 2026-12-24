import { describe, expect, it, vi } from 'vitest'
import { MOBILE_RELAY_HOST_ROWS_CHANGED_EVENT_RUNTIME_CAPABILITY } from '../../../../../shared/remote-runtime/relay/mobile-desktop-relay-contract'
import { MOBILE_RELAY_HOSTS_LIST_METHOD } from '../../../../../shared/remote-runtime/relay/mobile-relay-hosts-contract'
import type { RpcContext } from '../../core'
import type { RelayPhoneReader } from '../../../mobile-desktop-relay/mobile-relay-host-rows-announcer'
import { MOBILE_RELAY_HOSTS_METHODS } from './mobile-relay-hosts'

const listMethod = MOBILE_RELAY_HOSTS_METHODS.find(
  (entry) => entry.name === MOBILE_RELAY_HOSTS_LIST_METHOD
)!

function client(clientCapabilities: readonly string[], signal?: AbortSignal) {
  const list = vi.fn((_by?: RelayPhoneReader) => ({ hosts: [] }))
  const registerSubscriptionCleanup = vi.fn()
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the handlers read only these context fields.
  const ctx = {
    connectionId: 'client-1',
    clientCapabilities,
    signal,
    runtime: { registerSubscriptionCleanup },
    mobileRelayHosts: { list }
  } as unknown as RpcContext
  const readList = () => listMethod.handler(undefined, ctx)
  return { list, registerSubscriptionCleanup, readList }
}

const CAPABLE = [MOBILE_RELAY_HOST_ROWS_CHANGED_EVENT_RUNTIME_CAPABILITY]

describe('mobileRelay.hosts holds', () => {
  it('opens no watch for an older client, which never hears the event', async () => {
    const { list, readList } = client([])
    await readList()
    expect(list).toHaveBeenCalledWith(undefined)
  })

  it('holds the host list watch for a capable client that reads the list', async () => {
    const { list, readList } = client(CAPABLE)
    await readList()
    expect(list).toHaveBeenCalledWith(expect.objectContaining({ connectionId: 'client-1' }))
  })

  it('releases at once for a client that left while its read awaited', async () => {
    const controller = new AbortController()
    const { list, registerSubscriptionCleanup, readList } = client(CAPABLE, controller.signal)
    await readList()
    controller.abort()
    const release = vi.fn()
    list.mock.calls[0]?.[0]?.onClose(release)
    expect(release).toHaveBeenCalledTimes(1)
    expect(registerSubscriptionCleanup).not.toHaveBeenCalled()
  })
})
