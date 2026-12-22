// Per bot, the picture key the cloud last took and the account it took it as, so another account
// that signs in gets each picture; read from the connector's memory, never from disk.
export class BotAvatarSent {
  private readonly byBot = new Map<string, { account: string | null; picture: string }>()

  constructor(private readonly knownAccount: () => string | null | undefined) {}

  /** The signed-in account now, or null. */
  account(): string | null {
    return this.knownAccount() ?? null
  }

  /** Whether an account other than `account` is signed in now; none signed in is not another. */
  anotherThan(account: string | null): boolean {
    const now = this.account()
    return now !== null && now !== account
  }

  /** Whether the cloud already took `picture` as `account`; signed out (null), any account's counts. */
  took(botId: string, picture: string, account: string | null): boolean {
    const taken = this.byBot.get(botId)
    return taken?.picture === picture && (account === null || taken.account === account)
  }

  set(botId: string, account: string | null, picture: string): void {
    this.byBot.set(botId, { account, picture })
  }

  delete(botId: string): void {
    this.byBot.delete(botId)
  }

  keys(): IterableIterator<string> {
    return this.byBot.keys()
  }
}
