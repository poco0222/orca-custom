// The host the Orca sign-in fixtures share: a bot catalog, the cloud's answers signed in and out, and Sign in.
import { useAppStore } from '@/store'
import type { AppState } from '@/store/types'
import { publishBots } from '@/lib/bot-catalog-snapshot'
import { cancelConnectorConnect } from '@/lib/connector-connect-state'
import type { Bot } from '../../../../shared/bot-types'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { ORCA_CONNECTED, ORCA_SIGNED_OUT, orcaSignIn } from './orca-sign-in.test-fixture'
import { webhookSummaryFixture } from './webhooks/webhook-summary.test-fixture'

export const cos: Bot = {
  id: 'bot-cos',
  name: 'CoS',
  hostId: 'local',
  folder: 'cos',
  folderWorkspaceId: 'fw-cos',
  agent: 'claude',
  avatar: null,
  paused: false,
  notifications: { needsPermission: true, taskComplete: true, couldNotFinish: true },
  members: [],
  slack: null,
  linear: null,
  github: null,
  chatSessionId: null,
  createdAt: 1,
  updatedAt: 1
}
// On GitHub, with a webhook: what a signed-out owner finds paused.
export const onGitHub: Bot = { ...cos, github: {} }

export const connected = ORCA_CONNECTED
export const signedOut = ORCA_SIGNED_OUT

export const settle = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms))
const isSignedOut = (): boolean =>
  useAppStore.getState().orcaProfileAuthStatus?.state !== 'connected'

/** Signed out; Sign in waits on the browser, then signs in (or, `waits`, keeps waiting). */
export function signedOutStore(waits = false): Partial<AppState> {
  return {
    orcaProfileAuthStatus: signedOut,
    orcaProfileSignInProgress: null,
    connectCurrentOrcaProfile: orcaSignIn(async () => {
      useAppStore.setState({
        orcaProfileSignInProgress: { link: 'https://orca.example/sign-in?code=fixture' }
      })
      await (waits ? new Promise(() => {}) : settle(300))
      useAppStore.setState({ orcaProfileSignInProgress: null })
    })
  }
}

export async function click(name: string): Promise<void> {
  for (let tries = 0; tries < 60; tries++) {
    const button = [...document.querySelectorAll('button')].find(
      (candidate) => !candidate.disabled && candidate.textContent?.trim() === name
    )
    if (button) {
      button.click()
      return
    }
    await settle(50)
  }
}
export const signIn = async (): Promise<void> => {
  await click('Sign in')
  await settle(1500)
}

const notAnswered = async (): Promise<{ ok: false; error: string }> => ({
  ok: false,
  error: 'fixture'
})
const neverReturns = (): Promise<never> => new Promise(() => {})
// The cloud's answer while signed out, else `value`.
const cloud = (value: unknown) => async (): Promise<unknown> =>
  isSignedOut() ? { ok: false, error: 'signed_out' } : { ok: true, value }

const deployFinished = webhookSummaryFixture({
  botId: 'bot-cos',
  automationName: 'Deploy finished'
})

// The bots the host lists; a card's answer is kept on its bot.
let listed: Bot[] = []

export function stubCloud(): void {
  listed = [onGitHub]
  publishBots(listed)
  Reflect.set(window.api, 'botGitHub', {
    state: cloud({
      installUrl: 'https://github.com/apps/orca-ide/installations/new',
      account: { userId: '42', login: 'alice' },
      installations: [],
      defaultBotId: null
    }),
    users: notAnswered,
    connect: neverReturns,
    cancelConnect: async () => undefined
  })
  Reflect.set(window.api, 'shell', { ...window.api.shell, openUrl: async () => undefined })
  const runtime: unknown = window.api.runtime
  Reflect.set(window.api, 'runtime', {
    ...(typeof runtime === 'object' ? runtime : {}),
    call: async ({ method }: { method: string }) => {
      if (method === 'webhooks.list') {
        return isSignedOut()
          ? { ok: false, error: { code: 'webhooks_unavailable', message: 'signed out' } }
          : { ok: true, result: { hooks: [deployFinished] } }
      }
      // The chat's answer to the card is kept on the bot, as the host does.
      if (method === 'bots.update') {
        const answered: Bot = {
          ...onGitHub,
          offerAnswers: ['m-github', 'm-webhook'].map((cardId) => ({
            cardId,
            sent: { chosen: [] }
          }))
        }
        listed = [answered]
        publishBots(listed)
        return { ok: true, result: { bot: answered } }
      }
      if (method === 'bots.list') {
        return { ok: true, result: { bots: listed } }
      }
      if (method === 'webhooks.calls') {
        return { ok: true, result: { calls: [] } }
      }
      if (method === 'bots.access.list') {
        return {
          ok: true,
          result: isSignedOut() ? { ok: false, error: 'signed_out' } : { ok: true, value: [] }
        }
      }
      return { ok: false, error: { code: 'runtime_error', message: method } }
    }
  })
  cancelConnectorConnect(LOCAL_EXECUTION_HOST_ID, 'github')
}
