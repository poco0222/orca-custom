import type {
  BitbucketConnectArgs,
  BitbucketConnectResult,
  BitbucketConnectionStatus
} from '../../shared/bitbucket/bitbucket-credentials'
import { bitbucketConnectFailure } from '../../shared/bitbucket/bitbucket-credentials'

export type { BitbucketConnectArgs, BitbucketConnectResult, BitbucketConnectionStatus }

export async function connectBitbucket(
  _input: BitbucketConnectArgs
): Promise<BitbucketConnectResult> {
  return bitbucketConnectFailure('unreachable')
}

export async function disconnectBitbucket(): Promise<void> {
  throw new Error('Bitbucket is not supported in this build.')
}

export async function getBitbucketConnectionStatus(): Promise<BitbucketConnectionStatus> {
  return {
    configured: false,
    source: 'none',
    credentialProtection: null,
    account: null,
    authMode: null,
    email: null,
    baseUrl: null
  }
}
