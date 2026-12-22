// The words saved on bots and offer cards made from templates Orca no longer offers. They are kept only
// so those records still read in the UI language; nothing here can make a new bot.
export type RetiredBotTemplateText = {
  line: string
  watches: string
  does: string
  reports: string
}

export const RETIRED_BOT_TEMPLATE_TEXT: Readonly<Record<string, RetiredBotTemplateText>> = {
  'bug-investigation': {
    line: 'Reproduces a reported bug and finds where it starts.',
    watches: 'Bug reports you hand it, and Linear issues assigned to you',
    does: 'Reproduces the bug in a new workspace, finds where it starts, and proposes a fix.',
    reports: 'Here, when it has a repro and a cause'
  },
  briefing: {
    line: 'A weekly brief on the projects you pick.',
    watches: 'Linear projects and GitHub repos',
    does: 'Writes what changed, what’s blocked and what needs a decision.',
    reports: 'Here, Fridays at 3 PM'
  },
  'spec-drafts': {
    line: 'Turns a discussion into a short spec you can share.',
    watches: 'Slack threads and docs you hand it',
    does: 'Drafts a one-page spec: problem, decision, scope, open questions.',
    reports: 'Here, when you ask'
  },
  'backlog-cleanup': {
    line: 'Finds stale, duplicate and unowned issues.',
    watches: 'Linear issues for the team you pick',
    does: 'Lists stale issues, likely duplicates and issues with no owner.',
    reports: 'Here, on the 1st of each month'
  },
  support: {
    line: 'Keeps a list of questions nobody has answered.',
    watches: 'Slack channels you pick',
    does: 'Lists unanswered questions with links, and notes which already have a Linear issue.',
    reports: 'Here, every 2 hours on weekdays'
  },
  feedback: {
    line: 'Turns feedback into a weekly list of themes.',
    watches: 'Slack feedback channels',
    does: 'Groups feedback into themes with quotes and counts, and links existing Linear issues.',
    reports: 'Here, Mondays at 9 AM'
  },
  'bug-intake': {
    line: 'Turns bug reports in Slack into tracked issues with repro steps.',
    watches: 'The Slack channel where bugs are reported',
    does: 'Drafts a Linear issue with repro steps for each bug report; files it once approved.',
    reports: 'Here, when a bug is reported'
  },
  'incident-notes': {
    line: 'Keeps a timeline in an incident channel and drafts the write-up.',
    watches: 'The incident channel you pick, and its threads',
    does: 'Keeps a timestamped timeline, then drafts a blameless write-up.',
    reports: 'Here, during and after an incident'
  },
  'oncall-handoff': {
    line: 'A weekly summary of alerts, incidents and open follow-ups.',
    watches: 'Your alert channel and incident issues',
    does: 'Summarizes the week’s alerts and incidents, and lists open follow-ups.',
    reports: 'Here, Fridays at 4 PM'
  },
  followup: {
    line: 'Reminds you of replies you still owe.',
    watches: 'Slack threads and Linear comments',
    does: 'Finds questions to you with no reply, and things you said you’d do.',
    reports: 'Here, daily at 4 PM'
  },
  standup: {
    line: 'What you and your agents did yesterday, and what’s next.',
    watches: 'Your workspaces, pull requests and issues',
    does: 'Writes yesterday’s notes and today’s plan.',
    reports: 'Here, weekdays at 9 AM'
  },
  'email-digest': {
    line: 'Twice a day, the emails that need a reply from you.',
    watches: 'Your inbox',
    does: 'Lists emails that need a reply from you, newest first. Never sends email.',
    reports: 'Here, weekdays at 9 AM and 2 PM'
  },
  'meeting-prep': {
    line: 'Before each meeting, the issues, pull requests and docs it’s about.',
    watches: 'Your calendar',
    does: 'Before each meeting, lists the issues, pull requests and docs it is about.',
    reports: 'Here, before each meeting'
  }
}
