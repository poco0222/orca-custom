import type { BotTemplate } from '../bot-templates'

export const BOT_TEMPLATES_SUPPORT: readonly BotTemplate[] = [
  {
    id: 'issue-triage',
    category: 'support',
    name: 'GitHub issue triage',
    line: 'Labels new issues, finds duplicates and asks for missing details.',
    firstChat:
      'Goes through the last week of new issues in a repo you pick and proposes labels and duplicates here.',
    mascot: 'R3',
    watches: 'New issues in the repos you pick',
    does: 'Proposes labels and duplicates, and lists missing details, for each new issue.',
    reports: 'Here, when an issue is opened',
    connectors: ['github'],
    schedules: [],
    events: [
      {
        id: 'issue-opened',
        name: 'When an issue is opened: propose labels and duplicates',
        source: 'github',
        event: 'issue_opened',
        prompt:
          'An issue was opened. Triage it with the issue-triage skill and post the proposed labels, likely duplicate and missing details here. Change nothing on GitHub unless my owner said I can.'
      }
    ],
    skills: ['issue-triage'],
    example: [
      '#2210: bug, windows, duplicate of #2188.',
      '#2214 has no version or steps. Ask for them?'
    ]
  }
]
