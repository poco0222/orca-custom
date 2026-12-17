import { providerDisabledUsageSnapshot } from './disabled-usage-snapshot'
import { workSlot, WORK_ID } from '../../claude-accounts/runtime-auth/primary-claude'
import { hasClaudeSlotRoom } from '../providers/claude/claude-slot-room'
import { RateLimitServicePolling } from './service-polling'
import {
  INACTIVE_CODEX_PROBE_STAGGER_MS,
  INACTIVE_FETCH_DEBOUNCE_MS,
  type InactiveCodexAccountInfo,
  type InactiveCodexHome
} from './service-types'
import { startInactiveAntigravityFetch } from './service-inactive-antigravity'
import { runInactiveClaudeAccountsCoordinator } from './service-inactive-claude-fetch'
import { delayUnlessAborted } from '../../../shared/concurrency/abort-aware-delay'
import type { ProviderRateLimits } from '../../../shared/agent-usage/rate-limits/rate-limit-types'

export abstract class RateLimitServiceInactiveAccounts extends RateLimitServicePolling {
  workUsageScope(path: string) {
    return {
      scope: path,
      account: {
        key: path,
        read: () => this.customClaudeReading(true) ?? null,
        refresh: () => {
          if (!this.isClaudeOAuthUsageEnabled() || this.publicationStopped) {
            return false
          }
          void this.customClaudeRoom(true, true).catch(() => false)
          return true
        }
      }
    }
  }
  private customClaudeReading(work: boolean) {
    if (work) {
      return this.inactiveClaudeCache.get(WORK_ID)
    }
    return this.state.claude === providerDisabledUsageSnapshot('claude')
      ? this.providerUsageGate.peekSuspendedReading('claude')
      : this.state.claude
  }
  async customClaudeRoom(work: boolean, refresh: boolean) {
    const enabled = () =>
      !!workSlot() && this.isClaudeOAuthUsageEnabled() && !this.publicationStopped
    const pending = () => (work ? !!this.inactiveClaudeActivePass : this.isFetching)
    const read = () => this.customClaudeReading(work)
    const room = () => enabled() && !pending() && hasClaudeSlotRoom(read(), work, Date.now())
    if (!refresh || !enabled() || room()) {
      return room()
    }
    const previous = read()
    const update = async () => {
      if (pending()) {
        await (work ? this.inactiveClaudeActivePass?.promise : this.waitForFetchIdle())
      }
      if (!enabled() || pending() || read() !== previous) {
        return room()
      }
      if (work) {
        await this.pollClaudeWork(true, true)
      } else if (
        !this.isRetryAfterActive(previous ?? null) &&
        (previous?.status !== 'error' || this.failureRetryDue('claude', Date.now()))
      ) {
        this.lastActiveFailureRetryAtByProvider.claude = Date.now()
        await this.fetchClaudeOnly({ allowDisabled: true })
      }
      return room()
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      return await Promise.race([
        update(),
        new Promise<boolean>((resolve) => {
          timer = setTimeout(() => resolve(false), work ? 42000 : 15000)
        })
      ])
    } finally {
      clearTimeout(timer)
    }
  }
  private lastWorkPoll = 0
  protected override pollClaudeWork = async (manual = false, preview = false) => {
    if (!workSlot() || !this.isClaudeOAuthUsageEnabled() || this.publicationStopped) {
      return
    }
    const reading = this.inactiveClaudeCache.get(WORK_ID)
    if (
      this.isRetryAfterActive(reading ?? null) ||
      (!manual && reading && Date.now() - this.lastWorkPoll < 300000)
    ) {
      return
    }
    this.lastWorkPoll = Date.now()
    await this.fetchInactiveClaudeAccountsOnOpen(preview, manual)
  }
  /** Unselected accounts on the selected login's home (System default, legacy accounts) reuse its reading. */
  protected claudeReadsByHome(): Map<string, Promise<ProviderRateLimits>> {
    const active = this.state.claude
    const home = this.usageReadingAccounts.claude?.home
    // Why idle only: a running refresh keeps the old reading in state until it lands.
    const settled = active?.status === 'ok' || active?.status === 'error'
    return new Map(!this.isFetching && home && settled ? [[home, Promise.resolve(active)]] : [])
  }

  async fetchInactiveClaudeAccountsOnOpen(nativeChatPreview = false, force = false): Promise<void> {
    await runInactiveClaudeAccountsCoordinator(
      {
        isEnabled: (preview) =>
          this.isClaudeOAuthUsageEnabled() &&
          (preview
            ? this.providerUsageGate.getPolicy('claude', false, true) !== 'disabled'
            : this.isProviderUsageEnabled('claude')),
        isStopped: () => this.publicationStopped,
        getLastFetchAt: () => this.lastInactiveClaudeFetchAt,
        setLastFetchAt: (at) => {
          this.lastInactiveClaudeFetchAt = at
        },
        pruneState: () => this.pruneInactiveClaudeState(),
        resolveAccounts: () => this.inactiveClaudeAccountsResolver?.() ?? [],
        isCurrentAccount: (id) => this.isCurrentInactiveClaudeAccount(id),
        isRetryAfterActive: (limits) => this.isRetryAfterActive(limits),
        getGeneration: () => this.inactiveClaudeAccountsGeneration,
        beginCycle: () => {
          const controller = this.beginFetchCycle()
          return { controller, signal: this.claudeUsageFetchSignal(controller.signal) }
        },
        finishCycle: (controller) => this.finishFetchCycle(controller),
        readsByHome: () => this.claudeReadsByHome(),
        allowUsagePanelSupplement: () => this.shouldAllowClaudeUsagePanelSupplement(),
        networkProxySettings: () => this.networkProxySettingsResolver?.(),
        rejectedTokens: this.inactiveClaudeRejectedTokens,
        cache: this.inactiveClaudeCache,
        fetching: this.inactiveClaudeFetching,
        mergeFetch: (fresh, before, current, startedAt) =>
          this.mergeInactiveClaudeFetch(fresh, before, current, startedAt),
        recordReading: (limits, accountId) => this.recordUsageReading(limits, accountId),
        pushToRenderer: () => this.pushToRenderer(),
        getActivePass: () => this.inactiveClaudeActivePass,
        setActivePass: (pass) => {
          this.inactiveClaudeActivePass = pass
        },
        takeQueuedForce: () => {
          const queued = this.inactiveClaudeQueuedForce
          this.inactiveClaudeQueuedForce = null
          return queued
        },
        setQueuedForce: (queued) => {
          this.inactiveClaudeQueuedForce = queued
        }
      },
      nativeChatPreview,
      force
    )
  }

  async fetchInactiveCodexAccountsOnOpen(force = false): Promise<void> {
    if (!this.isProviderUsageEnabled('codex')) {
      return
    }
    if (!force && Date.now() - this.lastInactiveCodexFetchAt < INACTIVE_FETCH_DEBOUNCE_MS) {
      return
    }
    this.pruneInactiveCodexState()
    if (this.inactiveCodexFetchInFlight) {
      return
    }
    const accounts = (this.inactiveCodexAccountsResolver?.() ?? []).filter(
      (account) => !this.isRetryAfterActive(this.inactiveCodexCache.get(account.id) ?? null)
    )
    if (accounts.length === 0) {
      return
    }
    // Switching can activate a previewed account mid-fetch; ignore its stale preview result.
    const fetchGeneration = this.inactiveCodexAccountsGeneration
    const controller = this.beginFetchCycle()
    const signal = this.providerUsageFetchSignal('codex', controller.signal)
    const isCancelled = (): boolean =>
      signal.aborted || fetchGeneration !== this.inactiveCodexAccountsGeneration
    this.inactiveCodexFetchInFlight = true

    let staggerNextProbe = false
    const concurrentReads: Promise<void>[] = []
    try {
      for (const account of accounts) {
        if (isCancelled()) {
          break
        }
        if (staggerNextProbe) {
          await delayUnlessAborted(INACTIVE_CODEX_PROBE_STAGGER_MS, signal)
          if (isCancelled()) {
            break
          }
        }
        if (!this.isCurrentInactiveCodexAccount(account.id)) {
          this.inactiveCodexCache.delete(account.id)
          this.pushToRenderer()
          continue
        }
        const home = await account.resolveHome()
        if (isCancelled()) {
          break
        }
        if (home.kind === 'skip' || !this.isCurrentInactiveCodexAccount(account.id)) {
          continue
        }
        const read = this.readInactiveCodexAccount(account, home, isCancelled, signal)
        // HTTP-only reads start no app-server, so they run beside the probes instead of delaying them.
        if (home.backendUsageOnly) {
          concurrentReads.push(read)
          continue
        }
        staggerNextProbe = true
        await read
      }
    } finally {
      await Promise.all(concurrentReads)
      this.inactiveCodexFetchInFlight = false
      this.finishFetchCycle(controller)
    }
    if (!isCancelled()) {
      this.lastInactiveCodexFetchAt = Date.now()
    }
  }

  private inactiveAntigravityHost() {
    return this.buildInactiveAntigravityHost(
      () => this.isProviderUsageEnabled('antigravity'),
      (s) => this.providerUsageFetchSignal('antigravity', s),
      (a, k) => this.publishReconciledAccounts(a, k)
    )
  }

  fetchInactiveAntigravityAccountsOnOpen(force = false): Promise<void> {
    return startInactiveAntigravityFetch(this.inactiveAntigravityHost(), force)
  }

  private async fetchCodexForHome(
    account: InactiveCodexAccountInfo,
    home: Extract<InactiveCodexHome, { kind: 'ready' }>,
    signal: AbortSignal,
    backendUsageOnly = false
  ): Promise<ProviderRateLimits | null> {
    const { fetchCodexRateLimits } = await import('../providers/codex/codex-fetcher')
    if (signal.aborted) {
      return null
    }
    return fetchCodexRateLimits({
      codexHomePath: home.managedHomePath,
      readingAccount: account.readingAccount,
      ...(backendUsageOnly ? { backendUsageOnly: true } : {}),
      networkProxySettings: this.networkProxySettingsResolver?.(),
      signal
    })
  }

  private async readInactiveCodexAccount(
    account: InactiveCodexAccountInfo,
    home: Extract<InactiveCodexHome, { kind: 'ready' }>,
    isCancelled: () => boolean,
    signal: AbortSignal
  ): Promise<void> {
    this.inactiveCodexFetching.add(account.id)
    this.pushToRenderer()
    try {
      // Read the managed home directly; do not materialize credentials in the shared runtime.
      const fresh = await this.fetchCodexForHome(account, home, signal, home.backendUsageOnly)
      if (!fresh || isCancelled()) {
        return
      }
      if (!this.isCurrentInactiveCodexAccount(account.id)) {
        this.inactiveCodexCache.delete(account.id)
        return
      }
      const cached = this.inactiveCodexCache.get(account.id) ?? null
      const applied = this.applyStalePolicy(fresh, cached)
      this.inactiveCodexCache.set(account.id, applied)
      this.recordUsageReading(applied, account.id)
    } catch {
      // Isolate per-account failures so sibling previews continue.
    } finally {
      this.inactiveCodexFetching.delete(account.id)
      this.pushToRenderer()
    }
  }

  evictInactiveClaudeCache(accountId: string): void {
    this.inactiveClaudeAccountsGeneration += 1
    this.inactiveClaudeCache.delete(accountId)
    this.inactiveClaudeFetching.delete(accountId)
    this.pushToRenderer()
  }

  protected pruneInactiveClaudeState(): void {
    this.pruneInactiveMap(
      this.inactiveClaudeAccountsResolver?.(),
      this.inactiveClaudeCache,
      this.inactiveClaudeFetching
    )
  }

  protected pruneInactiveCodexState(): void {
    this.pruneInactiveMap(
      this.inactiveCodexAccountsResolver?.(),
      this.inactiveCodexCache,
      this.inactiveCodexFetching
    )
  }

  evictInactiveCodexCache(accountId: string): void {
    // Clear one account without invalidating sibling fetches/results.
    this.inactiveCodexCache.delete(accountId)
    this.inactiveCodexFetching.delete(accountId)
    this.pushToRenderer()
  }
}
