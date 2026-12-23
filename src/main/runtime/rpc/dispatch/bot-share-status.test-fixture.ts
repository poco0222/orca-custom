import { z } from 'zod'
import { lazyZodSchema } from '../../../../shared/schema/lazy-zod-schema'

export const StatusEvent = lazyZodSchema(() => {
  const Session = z.object({ sessionId: z.string() })
  return z.discriminatedUnion('type', [
    z.object({
      type: z.literal('snapshot'),
      sessions: z.array(Session),
      conversationNames: z.array(Session),
      namingActiveSessionIds: z.array(z.string())
    }),
    z.object({ type: z.literal('status'), session: Session }),
    Session.extend({ type: z.literal('outputRate') }),
    z.object({ type: z.literal('removed'), sessionIds: z.array(z.string()) })
  ])
})
