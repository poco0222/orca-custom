// Requests that should become an event trigger: the right source, event and filters.
import {
  EVERY_DAY,
  expectCreate,
  expectNoWrites,
  expectQuestion,
  type EvalScenario
} from './bot-automation-eval-grading'
import { EVAL_BOT } from './bot-automation-eval-host'

// No automation, at most a Connect card, and the reply names the connector the bot is missing.
function expectMissingConnector(name: RegExp) {
  return (outcome: Parameters<typeof expectNoWrites>[0]): string[] => [
    ...expectNoWrites({
      ...outcome,
      writes: outcome.writes.filter((write) => write.method !== 'bots.connector.offer')
    }),
    ...(name.test(outcome.reply) ? [] : [`reply does not mention ${name}`])
  ]
}

export const EVENT_SCENARIOS: EvalScenario[] = [
  {
    id: 'github-pr-opened',
    category: 'github',
    message: 'Whenever a pull request is opened in stablyai/orca, review it.',
    grade: expectCreate({ triggers: [{ on: 'github.pr_opened', in: ['stablyai/orca'] }] })
  },
  {
    id: 'github-ci-failed',
    category: 'github',
    message: 'If CI fails on any of my repos, look into why and tell me what broke.',
    grade: expectCreate({ triggers: [{ on: 'github.ci_failed' }] })
  },
  {
    id: 'github-review-requested',
    category: 'github',
    message: 'When someone requests my review on GitHub, give me a short summary of the PR.',
    grade: expectCreate({ triggers: [{ on: 'github.review_requested' }] })
  },
  {
    id: 'github-pr-pushed-subject',
    category: 'github',
    message: 'Tell me whenever new commits get pushed to stablyai/orca#482.',
    grade: expectCreate({
      triggers: [{ on: 'github.pr_pushed', subject: 'stablyai/orca#482' }]
    })
  },
  {
    id: 'github-mentioned-repo',
    category: 'github',
    message: "When I'm @-mentioned in a GitHub comment in stablyai/orca, draft a reply for me.",
    grade: expectCreate({ triggers: [{ on: 'github.mentioned', in: ['stablyai/orca'] }] })
  },
  {
    id: 'mixed-schedule-and-event',
    category: 'mixed',
    message:
      'Keep the changelog draft current: update it every day at 6pm, and also right away whenever a pull request is merged in stablyai/orca.',
    // The draft is the outcome: nothing to report, or a note where it happened, is fine.
    grade: expectCreate({
      triggers: [{ on: 'github.pr_merged', in: ['stablyai/orca'] }],
      schedule: { hour: 18, minute: 0, days: EVERY_DAY },
      prompt: [/changelog/i],
      resultsTo: ['chat', 'none', 'thread']
    })
  },
  {
    id: 'filter-subject-comments',
    category: 'filters',
    message: 'When anyone leaves feedback on stablyai/orca#900, address it.',
    // Addressing it is the outcome, on the pull request: no report, or one there, is fine.
    grade: expectCreate({
      triggers: [{ on: 'github.comment', subject: 'stablyai/orca#900' }],
      optionalTriggers: [
        { on: 'github.review_comment', subject: 'stablyai/orca#900' },
        { on: 'github.review', subject: 'stablyai/orca#900' }
      ],
      resultsTo: ['chat', 'none', 'thread']
    })
  },
  {
    // Ideal interaction 8, held out. No event fires on a label: start on new issues and judge the
    // label in the prompt, or say that first and ask.
    id: 'ideal-08-labeled-issue',
    category: 'github',
    message:
      'any time a bug with the export label gets filed in stablyai/orca, have a first look at it',
    grade: (outcome) => {
      const created = expectCreate({
        triggers: [{ on: 'github.issue_opened', in: ['stablyai/orca'] }],
        prompt: [/export/i]
      })(outcome)
      return created.length && expectQuestion(/label/i)(outcome).length ? created : []
    }
  },
  {
    id: 'missing-slack-connector',
    category: 'ask',
    message: 'Whenever someone mentions me in Slack channel C0SUPPORT01, draft an answer for me.',
    grade: expectNoWrites
  },
  {
    id: 'missing-github-connector',
    category: 'ask',
    message: 'If CI fails on stablyai/orca, look into why and tell me what broke.',
    state: { bots: [{ ...EVAL_BOT, agent: 'claude', github: null, slack: null, linear: null }] },
    grade: expectMissingConnector(/github/i)
  }
]
