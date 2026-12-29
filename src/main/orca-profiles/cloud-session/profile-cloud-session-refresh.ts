import type { OrcaCloudAuthConfig } from '../cloud-auth/profile-cloud-auth-config'
import type { ActiveOrcaProfileState } from '../profile-index-store'
import { orcaCloudSessionKey, type OrcaCloudSession } from './profile-cloud-session-store'
import {
  isAmbiguousCloudRequestFailure,
  OrcaCloudRequestError,
  refreshOrcaCloudSession
} from '../cloud-auth/profile-cloud-client'
import type { OrcaCloudSessionExchangeResponse } from './profile-cloud-session-exchange'
import {
  AMBIGUOUS_REFRESH_REPLAY_DELAY_MS,
  AmbiguousRefreshReplayBlockedError,
  blocksAmbiguousRefreshReplay,
  forgetAmbiguousRefreshAttempt,
  recordAmbiguousRefreshAttempt,
  wasRefreshTokenAmbiguouslyAttempted
} from './profile-cloud-refresh-replay-guard'
import { emitOrcaCloudSessionInvalidated } from './profile-cloud-session-invalidation'
import { knownHostInstallationId } from '../../runtime/hosts/platform-probe/host-descriptor'
import {
  cloudSessionGeneration,
  commitCloudSessionRotation,
  readCloudSession,
  signOutRevokedCloudSession,
  takeCloudSessionTicket
} from './profile-cloud-session-owner'

const CLOUD_SESSION_REFRESH_SKEW_MS = 60_000

export type FreshCloudSessionResult =
  | { status: 'found'; session: OrcaCloudSession }
  | { status: 'reconnect-required' }

export type CloudSessionOperationResult<T> =
  | { status: 'ok'; value: T }
  | { status: 'reconnect-required' }

function shouldRefreshCloudSession(session: OrcaCloudSession, now = Date.now()): boolean {
  return session.expiresAt <= now + CLOUD_SESSION_REFRESH_SKEW_MS
}

// A 403 is a permission answer, never an expired token, so only a 401 may force a refresh.
function isAccessTokenRejected(error: unknown): boolean {
  return error instanceof OrcaCloudRequestError && error.statusCode === 401
}

// An operation that keeps answering 401 must not rotate the token on every call.
const FORCED_REFRESH_BACKOFF_MS = 5 * 60_000
const lastForcedRefreshAt = new Map<string, { key: string; at: number }>()

function takeForcedRefreshSlot({ profileKey, key }: RefreshScope, now = Date.now()): boolean {
  const last = lastForcedRefreshAt.get(profileKey)
  // A clock rollback must not stretch the backoff.
  if (last?.key === key && now >= last.at && now - last.at < FORCED_REFRESH_BACKOFF_MS) {
    return false
  }
  lastForcedRefreshAt.set(profileKey, { key, at: now })
  return true
}

// Only the auth server's own verdict may discard a sign-in; proxies, outages and limits never do.
function isRefreshTokenRejected(error: unknown): boolean {
  return (
    error instanceof OrcaCloudRequestError &&
    error.statusCode === 401 &&
    error.errorCode === 'invalid_refresh_token'
  )
}

const inflightCloudSessionRefreshes = new Map<string, Promise<OrcaCloudSession>>()

class StaleCloudSessionMutationError extends Error {
  constructor() {
    super('stale_cloud_session_mutation')
  }
}

type RefreshScope = {
  profileId: string
  userDataPath: string
  profileKey: string
  key: string
  matches: (identity: OrcaCloudSession['identity']) => boolean
  current: (original: OrcaCloudSession) => OrcaCloudSession | null
}

function refreshScope(active: ActiveOrcaProfileState, userDataPath: string): RefreshScope {
  const { id: profileId, cloud } = active.profile
  const userId = cloud?.userId
  const cloudProfileId = cloud?.cloudProfileId
  const generation = cloudSessionGeneration(profileId, userDataPath)
  const profileKey = orcaCloudSessionKey(profileId, userDataPath)
  const matches = (identity: OrcaCloudSession['identity']) =>
    !!userId &&
    !!cloudProfileId &&
    (!identity || (identity.userId === userId && identity.cloudProfileId === cloudProfileId))
  return {
    profileId,
    userDataPath,
    profileKey,
    key: JSON.stringify([profileKey, generation, userId, cloudProfileId]),
    matches,
    current(original) {
      if (
        !matches(original.identity) ||
        cloudSessionGeneration(profileId, userDataPath) !== generation
      ) {
        return null
      }
      const stored = readCloudSession(profileId, userDataPath)
      if (stored.status !== 'found' || !matches(stored.session.identity)) {
        return null
      }
      // A legacy token can refresh itself, but an unstamped replacement proves no ownership.
      if (
        !stored.session.identity &&
        (stored.session.refreshToken !== original.refreshToken ||
          stored.session.accessToken !== original.accessToken)
      ) {
        return null
      }
      return stored.session
    }
  }
}

function clearCloudSessionIfUnchanged(
  { profileId, userDataPath, key }: RefreshScope,
  failed: OrcaCloudSession
): void {
  if (wasRefreshTokenAmbiguouslyAttempted(key, failed.refreshToken)) {
    console.warn(
      '[orca-cloud] orca_cloud_refresh_possible_replay: refresh rejected 401 for a token whose earlier attempt never answered'
    )
  }
  if (!signOutRevokedCloudSession(profileId, userDataPath, failed)) {
    return
  }
  forgetAmbiguousRefreshAttempt(key)
  emitOrcaCloudSessionInvalidated()
}

type CloudSessionRefreshAttempt =
  | { status: 'refreshed'; response: OrcaCloudSessionExchangeResponse }
  | { status: 'rotated-elsewhere'; session: OrcaCloudSession }

function isRetryableCloudRefreshRejection(error: unknown): boolean {
  return error instanceof OrcaCloudRequestError && error.statusCode >= 500
}

async function attemptCloudSessionRefresh(
  scope: RefreshScope,
  config: OrcaCloudAuthConfig,
  session: OrcaCloudSession
): Promise<CloudSessionRefreshAttempt> {
  const { key, userDataPath } = scope
  // The per-install id the connector token is minted for, as this process last read it (share-list
  // reads and sign-in load it first); without one there is no wake token.
  const machineId = knownHostInstallationId(userDataPath)
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await refreshOrcaCloudSession(config, session, machineId)
      forgetAmbiguousRefreshAttempt(key)
      return { status: 'refreshed', response }
    } catch (error) {
      const ambiguous = isAmbiguousCloudRequestFailure(error)
      if (ambiguous) {
        recordAmbiguousRefreshAttempt(key, session.refreshToken)
      }
      if (attempt > 0 || (!ambiguous && !isRetryableCloudRefreshRejection(error))) {
        throw error
      }
      // An unanswered attempt may have rotated the token; replay it once while the server's
      // rotation grace still returns the successor, instead of after the grace treats it as reuse.
      if (ambiguous) {
        await new Promise((resolve) => setTimeout(resolve, AMBIGUOUS_REFRESH_REPLAY_DELAY_MS))
      }
      // Reuse concurrent rotations instead of replaying the now-spent token.
      const current = scope.current(session)
      if (!current) {
        throw new StaleCloudSessionMutationError()
      }
      if (current.refreshToken !== session.refreshToken) {
        return { status: 'rotated-elsewhere', session: current }
      }
    }
  }
}

async function refreshStoredCloudSession(
  config: OrcaCloudAuthConfig,
  scope: RefreshScope,
  session: OrcaCloudSession
): Promise<OrcaCloudSession> {
  const { key, profileId, userDataPath } = scope
  const current = scope.current(session)
  if (!current) {
    throw new StaleCloudSessionMutationError()
  }
  // Single-flight rotating tokens: a duplicate POST can revoke the whole family.
  const inflight = inflightCloudSessionRefreshes.get(key)
  if (inflight) {
    return inflight
  }
  if (current.refreshToken !== session.refreshToken) {
    return current
  }
  const task = (async () => {
    if (blocksAmbiguousRefreshReplay(key, session.refreshToken)) {
      throw new AmbiguousRefreshReplayBlockedError()
    }
    const ticket = takeCloudSessionTicket(profileId, userDataPath)
    const attempt = await attemptCloudSessionRefresh(scope, config, session)
    if (attempt.status === 'rotated-elsewhere') {
      return attempt.session
    }
    const refreshed = attempt.response
    if (!scope.matches(refreshed.cloud) || !scope.current(session)) {
      throw new StaleCloudSessionMutationError()
    }
    const saved = commitCloudSessionRotation(profileId, userDataPath, ticket, session, refreshed)
    if (!saved) {
      throw new StaleCloudSessionMutationError()
    }
    return saved
  })()
  inflightCloudSessionRefreshes.set(key, task)
  try {
    return await task
  } finally {
    inflightCloudSessionRefreshes.delete(key)
  }
}

export async function readFreshOrcaCloudSession(
  config: OrcaCloudAuthConfig,
  active: ActiveOrcaProfileState,
  userDataPath: string
): Promise<FreshCloudSessionResult> {
  const session = readCloudSession(active.profile.id, userDataPath)
  if (
    session.status !== 'found' ||
    !refreshScope(active, userDataPath).matches(session.session.identity)
  ) {
    return { status: 'reconnect-required' }
  }
  if (!shouldRefreshCloudSession(session.session)) {
    return { status: 'found', session: session.session }
  }
  return forceRefreshOrcaCloudSession(config, active, userDataPath, session.session)
}

export async function forceRefreshOrcaCloudSession(
  config: OrcaCloudAuthConfig,
  active: ActiveOrcaProfileState,
  userDataPath: string,
  session: OrcaCloudSession
): Promise<FreshCloudSessionResult> {
  const scope = refreshScope(active, userDataPath)
  try {
    const refreshed = await refreshStoredCloudSession(config, scope, session)
    const current = scope.current(refreshed)
    return current ? { status: 'found', session: current } : { status: 'reconnect-required' }
  } catch (error) {
    if (error instanceof StaleCloudSessionMutationError || !scope.current(session)) {
      return { status: 'reconnect-required' }
    }
    if (isRefreshTokenRejected(error)) {
      clearCloudSessionIfUnchanged(scope, session)
      return { status: 'reconnect-required' }
    }
    throw error
  }
}

export async function runWithFreshOrcaCloudSession<T>(
  config: OrcaCloudAuthConfig,
  active: ActiveOrcaProfileState,
  userDataPath: string,
  operation: (session: OrcaCloudSession) => Promise<T>
): Promise<CloudSessionOperationResult<T>> {
  const scope = refreshScope(active, userDataPath)
  const session = await readFreshOrcaCloudSession(config, active, userDataPath)
  if (session.status !== 'found' || !scope.current(session.session)) {
    return { status: 'reconnect-required' }
  }
  try {
    return { status: 'ok', value: await operation(session.session) }
  } catch (error) {
    if (!isAccessTokenRejected(error)) {
      throw error
    }
    if (!scope.current(session.session)) {
      return { status: 'reconnect-required' }
    }
    const refreshed = await refreshAfterRejectedAccessToken(
      config,
      active,
      userDataPath,
      session.session
    )
    if (refreshed.status === 'skipped') {
      throw error
    }
    if (refreshed.status !== 'found' || !scope.current(refreshed.session)) {
      return { status: 'reconnect-required' }
    }
    // The auth server just accepted this session, so a second rejection is the operation's error.
    return { status: 'ok', value: await operation(refreshed.session) }
  }
}

/**
 * After a 401 for `session`'s access token: reuses a rotation that already happened or is in
 * flight, else starts one at most once per backoff per session, shared by every caller.
 */
export async function refreshAfterRejectedAccessToken(
  config: OrcaCloudAuthConfig,
  active: ActiveOrcaProfileState,
  userDataPath: string,
  session: OrcaCloudSession
): Promise<FreshCloudSessionResult | { status: 'skipped' }> {
  const scope = refreshScope(active, userDataPath)
  const stored = scope.current(session)
  if (!stored) {
    return { status: 'reconnect-required' }
  }
  if (
    stored.refreshToken === session.refreshToken &&
    !inflightCloudSessionRefreshes.has(scope.key) &&
    !takeForcedRefreshSlot(scope)
  ) {
    return { status: 'skipped' }
  }
  return forceRefreshOrcaCloudSession(config, active, userDataPath, session)
}
