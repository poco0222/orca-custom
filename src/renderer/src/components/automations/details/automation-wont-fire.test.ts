import { describe, expect, it } from 'vitest'
import type { AutomationEventTrigger } from '../../../../../shared/automation-event-triggers'
import { EVENT_ONLY_SCHEDULE } from '../../../../../shared/automation-event-triggers'
import { automationWontFire } from './automation-wont-fire'

const bot = {
  id: 'bot-1',
  name: 'Scout',
  slack: { appId: 'A1', teamId: 'T1' },
  linear: null,
  github: null,
  google: true
}
const slack: AutomationEventTrigger = { id: 'on-1', source: 'slack', event: 'message' }
const gitHub: AutomationEventTrigger = { id: 'on-2', source: 'github', event: 'pr_merged' }

const wontFire = (
  on: AutomationEventTrigger[],
  owner: typeof bot | (Omit<typeof bot, 'github'> & { github: object }) = bot
) => automationWontFire({ bot: { botId: bot.id }, on, ...EVENT_ONLY_SCHEDULE }, [owner])

describe('automationWontFire', () => {
  it('says a removed service no longer starts it, even on a bot still linked there', () => {
    expect(wontFire([slack])).toMatchObject({
      bot,
      label: 'Won’t run: Slack events are no longer supported',
      needsConnector: false
    })
  })

  it('still offers the GitHub connector', () => {
    expect(wontFire([gitHub])).toMatchObject({
      label: 'Won’t run: needs the GitHub connector',
      needsConnector: true
    })
    expect(wontFire([gitHub], { ...bot, github: {} })).toBeNull()
  })
})
