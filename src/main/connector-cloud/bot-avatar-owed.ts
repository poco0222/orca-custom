import type { ConnectorBack } from './connector-reach'

// Pictures awaiting a sign-in. Retry once on a healthy poll and again on recovery or sign-in.
export class BotAvatarOwed {
  private readonly owed = new Set<string>()
  // Owed bots the poll's next answer may resend: failed, not refused, and not yet resent on an answer. A
  // healthy poll visits only these, so debt it can't send costs it nothing.
  private readonly answerable = new Set<string>()
  // Owed bots already resent on an answer: they wait for a real step, never the poll's pace.
  private readonly answered = new Set<string>()

  add(botId: string): void {
    this.owed.add(botId)
    if (!this.answered.has(botId)) {
      this.answerable.add(botId)
    }
  }

  has(botId: string): boolean {
    return this.owed.has(botId)
  }

  /** A real step for this bot (its write, a send taken): nothing is owed or used up. */
  delete(botId: string): void {
    this.owed.delete(botId)
    this.answerable.delete(botId)
    this.answered.delete(botId)
  }

  /** A real step for every bot. */
  clear(): void {
    this.owed.clear()
    this.answerable.clear()
    this.answered.clear()
  }

  take(why: ConnectorBack): string[] {
    if (why === 'answered') {
      const due = [...this.answerable]
      for (const botId of due) {
        this.owed.delete(botId)
        this.answerable.delete(botId)
        this.answered.add(botId)
      }
      return due
    }
    this.answered.clear()
    const due = [...this.owed]
    for (const botId of due) {
      this.owed.delete(botId)
      this.answerable.delete(botId)
    }
    return due
  }

  keys(): IterableIterator<string> {
    return new Set([...this.owed, ...this.answered]).values()
  }
}
