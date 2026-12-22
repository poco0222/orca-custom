import { rejectRetiredProvider } from '../../../../providers/accounts/retired-provider'
import { defineMethod } from '../../core'
import {
  UsageCredentialApiKeyParams,
  UsageCredentialSessionCookieParams
} from '../../../../../shared/rpc-contract/accounts/usage-credentials-params'
import {
  clearMiniMaxApiKeyCredential,
  clearMiniMaxSessionCookieCredential,
  getMiniMaxCredentialsStatus
} from '../../../../minimax/minimax-credential-commands'
import {
  clearZcodePlanApiKeyCredential,
  getZcodePlanCredentialsStatus
} from '../../../../zcode/zcode-plan-credential-commands'
import {
  assertDeepSeekApiKeyOpensHere,
  clearDeepSeekApiKeyCredential,
  getDeepSeekCredentialsStatus,
  saveDeepSeekApiKeyCredential
} from '../../../../deepseek/deepseek-credential-commands'

// Host pollers own these keys; replies expose presence/protection only. Hosts without pollers refuse calls (including WSL).
// Never overwrite keys sealed by another Orca app; forgetting them is allowed.
export const USAGE_CREDENTIAL_METHODS = [
  defineMethod({
    name: 'accounts.minimaxCredentialsStatus',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_, { runtime }) => {
      runtime.requireUsageRateLimits()
      return getMiniMaxCredentialsStatus()
    }
  }),
  defineMethod({
    name: 'accounts.minimaxSaveApiKey',
    permission: 'accounts-admin',
    share: 'not-shared',
    params: UsageCredentialApiKeyParams,
    handler: async (): ReturnType<typeof getMiniMaxCredentialsStatus> => rejectRetiredProvider()
  }),
  defineMethod({
    name: 'accounts.minimaxClearApiKey',
    permission: 'accounts-admin',
    share: 'not-shared',
    params: null,
    handler: async (_, { runtime }) => {
      const rateLimits = runtime.requireUsageRateLimits()
      return clearMiniMaxApiKeyCredential(rateLimits)
    }
  }),
  defineMethod({
    name: 'accounts.minimaxSaveSessionCookie',
    permission: 'accounts-admin',
    share: 'not-shared',
    params: UsageCredentialSessionCookieParams,
    handler: async (): ReturnType<typeof getMiniMaxCredentialsStatus> => rejectRetiredProvider()
  }),
  defineMethod({
    name: 'accounts.minimaxClearSessionCookie',
    permission: 'accounts-admin',
    share: 'not-shared',
    params: null,
    handler: async (_, { runtime }) => {
      const rateLimits = runtime.requireUsageRateLimits()
      return clearMiniMaxSessionCookieCredential(rateLimits)
    }
  }),
  defineMethod({
    name: 'accounts.zcodePlanCredentialsStatus',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_, { runtime }) => {
      runtime.requireUsageRateLimits()
      return getZcodePlanCredentialsStatus()
    }
  }),
  defineMethod({
    name: 'accounts.zcodePlanSaveApiKey',
    permission: 'accounts-admin',
    share: 'not-shared',
    params: UsageCredentialApiKeyParams,
    handler: async (): ReturnType<typeof getZcodePlanCredentialsStatus> => rejectRetiredProvider()
  }),
  defineMethod({
    name: 'accounts.zcodePlanClearApiKey',
    permission: 'accounts-admin',
    share: 'not-shared',
    params: null,
    handler: async (_, { runtime }) => {
      const rateLimits = runtime.requireUsageRateLimits()
      return clearZcodePlanApiKeyCredential(rateLimits)
    }
  }),
  defineMethod({
    name: 'accounts.deepseekCredentialsStatus',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_, { runtime }) => {
      runtime.requireUsageRateLimits()
      return getDeepSeekCredentialsStatus()
    }
  }),
  defineMethod({
    name: 'accounts.deepseekSaveApiKey',
    permission: 'accounts-admin',
    share: 'not-shared',
    params: UsageCredentialApiKeyParams,
    handler: async ({ apiKey }, { runtime }) => {
      const rateLimits = runtime.requireUsageRateLimits()
      await assertDeepSeekApiKeyOpensHere()
      return saveDeepSeekApiKeyCredential(rateLimits, apiKey)
    }
  }),
  defineMethod({
    name: 'accounts.deepseekClearApiKey',
    permission: 'accounts-admin',
    share: 'not-shared',
    params: null,
    handler: async (_, { runtime }) => {
      const rateLimits = runtime.requireUsageRateLimits()
      return clearDeepSeekApiKeyCredential(rateLimits)
    }
  })
] as const
