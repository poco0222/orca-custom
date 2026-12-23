import type { OutputResponse } from '../journal-ingress/structured-agent-session-ephemeral-publications'
import { SessionOutputRates } from './session-output-rates'
import { retainedStructuredStatusSummaries } from './structured-agent-session-status-summary'
import {
  structuredAgentSessionNamingSnapshot,
  type StructuredAgentSessionStatusFeedDeps,
  type StatusPublication,
  type RemovedStatusSession,
  type StructuredAgentSessionStatusSubscriber
} from './structured-agent-session-status-feed-deps'
import type { AgentSessionStatusEvent } from '../../../../shared/agent-session/agent-session-wire'

/** How many removed sessions a new reader is told of; older ones stay only on readers offline since. */
const RECENTLY_REMOVED_STATUS_MAX = 256

export class StructuredAgentSessionStatusSubscriptions {
  private readonly subscribers = new Map<string, StructuredAgentSessionStatusSubscriber>()
  // Snapshots merge into what a reader kept, so one offline at a removal learns of it on its return.
  // In memory only: a reader offline across a host restart keeps the stale row until it reloads.
  private readonly recentlyRemoved = new Map<string, RemovedStatusSession>()

  readonly rates = new SessionOutputRates((event) => this.broadcast(event))
  observe(
    publication: StatusPublication | undefined,
    id: string,
    turn: string,
    text: string,
    response?: OutputResponse,
    waitMs?: number
  ): void {
    if (publication) {
      const { agent, model } = publication.summary
      this.rates.observe(
        id,
        agent,
        model,
        turn,
        text,
        response,
        waitMs,
        publication.summary.status === 'working' && !publication.summary.stopping
      )
    }
  }

  subscribe(
    subscriber: StructuredAgentSessionStatusSubscriber,
    deps: StructuredAgentSessionStatusFeedDeps,
    published: ReadonlyMap<string, StatusPublication>,
    refresh: (id: string) => void
  ): () => void {
    // Naming completion must be observable even if a held journal cannot be read.
    if (deps.namingActiveSessionIds || deps.listConversations) {
      this.emit(subscriber, structuredAgentSessionNamingSnapshot(deps))
    }
    // Reproject before registering: existing readers get changes; the new reader gets one snapshot.
    for (const [sessionId] of deps.sessions) {
      refresh(sessionId)
    }
    const unsubscribe = this.add(subscriber)
    this.emit(subscriber, {
      type: 'snapshot',
      sessions: retainedStructuredStatusSummaries(published.values(), deps)
    })
    this.rates.replay((event) => this.emit(subscriber, event))
    return unsubscribe
  }

  add(subscriber: StructuredAgentSessionStatusSubscriber): () => void {
    this.subscribers.set(subscriber.id, subscriber)
    // Before its snapshot, which restores any session listed again.
    this.emitRemoved(subscriber, [...this.recentlyRemoved.values()])
    return () => this.unsubscribe(subscriber.id)
  }

  remove(sessions: readonly RemovedStatusSession[]): void {
    for (const session of sessions) {
      this.recentlyRemoved.set(session.sessionId, session)
    }
    for (const sessionId of this.recentlyRemoved.keys()) {
      if (this.recentlyRemoved.size <= RECENTLY_REMOVED_STATUS_MAX) {
        break
      }
      this.recentlyRemoved.delete(sessionId)
    }
    // Map iteration permits failed subscribers to remove themselves.
    for (const subscriber of this.subscribers.values()) {
      this.emitRemoved(subscriber, sessions)
    }
  }

  private emitRemoved(
    subscriber: StructuredAgentSessionStatusSubscriber,
    sessions: readonly RemovedStatusSession[]
  ): void {
    const sessionIds = sessions.flatMap(({ sessionId, agent }) =>
      subscriber.readsAgent?.(agent) === false ? [] : [sessionId]
    )
    if (sessionIds.length > 0) {
      this.emit(subscriber, { type: 'removed', sessionIds })
    }
  }

  unsubscribe(id: string): void {
    const subscriber = this.subscribers.get(id)
    if (subscriber) {
      this.subscribers.delete(id)
      try {
        subscriber.emit({ type: 'end' })
      } catch {}
    }
  }

  broadcast = (event: AgentSessionStatusEvent): void => {
    if (event.type === 'status') {
      // A published status supersedes any prior removal tombstone for the same session.
      this.rates.syncModel(event.session.sessionId, event.session.agent, event.session.model)
      this.recentlyRemoved.delete(event.session.sessionId)
    }
    // Map iteration permits failed subscribers to remove themselves.
    for (const subscriber of this.subscribers.values()) {
      this.emit(subscriber, event)
    }
  }

  emit(subscriber: StructuredAgentSessionStatusSubscriber, event: AgentSessionStatusEvent): void {
    try {
      if (event.type === 'outputRate' && subscriber.readsAgent?.(event.agent) === false) {
        return
      }
      subscriber.emit(event)
    } catch {
      this.subscribers.delete(subscriber.id)
    }
  }
}
