import { expect, it } from 'vitest'
import type { RpcContext } from '../../core'
import { CONNECTOR_METHODS } from './connector'

it.each(['slack', 'linear', 'discord', 'unknown'])(
  'refuses a historical %s thread before resolving an attachment or opening the cloud',
  async (source) => {
    const method = CONNECTOR_METHODS.find((entry) => entry.name === 'connector.reply')
    if (!method) {
      throw new Error('missing reply method')
    }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the reply target may be consulted for a retired source.
    const context = {
      runtime: {
        getExternalConversationSeam: () => ({
          replyTarget: () => ({ key: { source, externalId: 'owner/repo#1' }, turnId: 1 })
        })
      }
    } as unknown as RpcContext
    await expect(
      method.handler(
        { sessionId: 'chat', replyId: 'reply', text: '<html>old</html>', pagesAsFiles: true },
        context
      )
    ).rejects.toThrow('not_a_cloud_conversation')
  }
)
