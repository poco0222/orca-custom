import { expect, it, vi } from 'vitest'
import { RuntimeClient } from '../runtime/client'
import { TERMINAL_HANDLERS } from './terminal'

it.each(['send', 'close', 'split', 'rename', 'switch', 'set-pane-title'])(
  'never guesses a remote target for terminal %s',
  async (command) => {
    const client = new RuntimeClient('/tmp/orca-unused', 1000, 'synthetic', null)
    vi.spyOn(client, 'call').mockRejectedValue(new Error('unexpected remote access'))
    const flags = new Map<string, string | boolean>()
    if (command === 'send') {
      flags.set('enter', true)
    }
    if (command === 'set-pane-title') {
      flags.set('title', 'test')
    }
    await expect(
      TERMINAL_HANDLERS[`terminal ${command}`]({ client, flags, cwd: '/', json: true })
    ).rejects.toMatchObject({
      code: 'invalid_argument',
      message: expect.stringContaining('--terminal')
    })
  }
)
