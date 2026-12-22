import type { z } from 'zod'
import type { ConnectorResult } from './connector-cloud-request'
import { unsupportedConnector } from './connector-replies'

export type InviteWakeEvent = 'opened' | 'closed' | 'shares-changed'

export type ShareReadOptions = { timeoutMs?: number; signal?: AbortSignal }

export type ShareRead = <TSchema extends z.ZodType>(
  path: string,
  schema: TSchema,
  options?: ShareReadOptions
) => Promise<ConnectorResult<z.infer<TSchema>>>

// Older hosts still subscribe to this interface. No invite socket or token is needed.
export class InviteWake {
  get up(): boolean {
    return false
  }

  readonly readShares: ShareRead = async () => unsupportedConnector
  listen(_listener: (event: InviteWakeEvent) => void): () => void {
    return () => {}
  }
  stop(): void {}
}
