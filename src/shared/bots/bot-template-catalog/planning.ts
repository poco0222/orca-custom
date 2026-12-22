import type { BotTemplate } from '../bot-templates'

export const BOT_TEMPLATES_PLANNING: readonly BotTemplate[] = [
  {
    id: 'docs-upkeep',
    category: 'planning',
    name: 'Docs upkeep',
    line: 'Flags docs that no longer match merged code.',
    firstChat:
      'Reads last week’s merged pull requests and lists docs pages that now say something wrong.',
    mascot: 'L2',
    watches: 'Merged pull requests and the docs in the repos you pick',
    does: 'Lists docs pages that no longer match what merged, with the line that is now wrong.',
    reports: 'Here, Wednesdays at 10 AM',
    connectors: ['github'],
    schedules: [
      {
        id: 'weekly-docs',
        when: 'Wednesdays at 10 AM',
        what: 'Docs to update',
        rrule: '0 10 * * 3',
        prompt:
          'Read last week’s merged pull requests in the repos my owner picked and list docs pages that now say something wrong, with the page, the line and what changed.'
      }
    ],
    events: [],
    skills: [],
    example: [
      'docs/remote.md still says SSH needs a restart; #4108 removed that.',
      '1 more page mentions the old setting name.'
    ]
  }
]
