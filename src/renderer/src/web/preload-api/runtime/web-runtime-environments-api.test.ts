// @vitest-environment happy-dom

import { afterEach, expect, it } from 'vitest'
import { readStoredWebRuntimeEnvironment } from '../../pairing/web-runtime-environment'
import { createRuntimeEnvironmentsApi } from './web-runtime-environments-api'

afterEach(() => window.localStorage.clear())

it.each(['mobile', '', null])('does not save a pairing code with scope %j', async (scope) => {
  const offer = {
    v: 2,
    endpoint: 'ws://127.0.0.1:6768',
    deviceToken: 'token',
    publicKeyB64: 'public-key',
    scope
  }
  await expect(
    createRuntimeEnvironmentsApi().addFromPairingCode({
      name: 'Server',
      pairingCode: btoa(JSON.stringify(offer))
    })
  ).rejects.toThrow('Invalid Orca pairing code.')
  expect(readStoredWebRuntimeEnvironment()).toBeNull()
})
