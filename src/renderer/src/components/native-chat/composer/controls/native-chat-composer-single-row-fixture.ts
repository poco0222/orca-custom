import type { Repo } from '../../../../../../shared/repository/repo-types'
import type { Worktree } from '../../../../../../shared/worktree/types'
import type {
  SessionOptionDescriptor,
  SessionOptionsSurface
} from '../../../../../../shared/native-chat/input/native-chat-session-options'
import type { NativeChatContextUsageSummary } from '../../../../../../shared/native-chat/native-chat-context-usage-summary'
import type { NativeChatSlackMirror } from '../../slack-mirror/native-chat-slack-mirror'
import type { NativeChatAntigravityAuth } from '../../antigravity-auth/native-chat-antigravity-auth'

export const SINGLE_ROW_TAB = 'composer-single-row-tab'
export const LONG_BRANCH = 'feat/solid-glass-composer-single-row-density-overflow-verification-2026'
export const noop = (): void => {}
const ime = { isComposing: () => false, ownsKeyDown: () => false, reset: noop, setComposing: noop }

const selectOption = (
  id: string,
  label: string,
  category: SessionOptionDescriptor['category'],
  currentValue: string,
  choices: [string, string][],
  settingsAgent?: string
): SessionOptionDescriptor => ({
  id,
  label,
  category,
  transport: 'agent-session',
  valueSource: 'applied',
  settable: true,
  kind: {
    type: 'select',
    currentValue,
    ...(settingsAgent ? { settingsAgent } : {}),
    choices: choices.map(([value, choiceLabel]) => ({ value, label: choiceLabel }))
  }
})

export const SNAPSHOT: SessionOptionDescriptor[] = [
  selectOption(
    'permissionMode',
    'Permissions',
    'mode',
    'ask',
    [
      ['ask', 'Ask for approval'],
      ['accept-edits', 'Accept edits'],
      ['auto', 'Approve for me'],
      ['full-access', 'Full access']
    ],
    'claude'
  ),
  selectOption('model', 'Model', 'model', 'opus', [
    ['opus', 'opus-5.5'],
    ['sonnet', 'sonnet-5.5']
  ]),
  selectOption('effort', 'Reasoning effort', 'thought_level', 'medium', [
    ['low', 'Low'],
    ['medium', 'Medium'],
    ['high', 'High']
  ])
]

export const SURFACE: SessionOptionsSurface = {
  getSnapshot: () => SNAPSHOT,
  subscribe: () => noop,
  setOption: async () => ({ snapshot: SNAPSHOT }),
  invokeAction: async () => ({ snapshot: SNAPSHOT })
}

export const USAGE: NativeChatContextUsageSummary = {
  usedTokens: 86_300,
  windowTokens: 200_000,
  percentage: 43.2,
  estimated: false,
  rows: [
    { name: 'System & tools', tokens: 22_000, percentage: 11 },
    { name: 'Files', tokens: 34_300, percentage: 17.2 },
    { name: 'Messages', tokens: 30_000, percentage: 15 }
  ]
}

export const SYNTHETIC_IMAGE = `data:image/svg+xml;utf8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><rect width="120" height="120" rx="12" fill="#334155"/><circle cx="44" cy="46" r="14" fill="#93c5fd"/><path d="M18 96 L52 62 L76 84 L92 70 L108 96 Z" fill="#64748b"/></svg>')}`

export const SYNTHETIC_SLACK: NativeChatSlackMirror = {
  bot: () => null,
  botName: 'Atlas',
  sessionId: 'fixture-session',
  anyPosted: true,
  link: {
    source: 'slack',
    externalId: 'T0001:C0001:1700000000.000100',
    sessionId: 'fixture-session',
    agent: 'claude',
    paneKey: 'fixture-pane',
    title: '#design-sync',
    mirror: true,
    createdAt: 1
  },
  setOn: async () => true,
  post: async () => true,
  status: async () => null
}

export const SYNTHETIC_AUTH: NativeChatAntigravityAuth = {
  host: { kind: 'local' },
  ownLogin: false,
  keyAndAdc: true,
  switching: null,
  detection: {
    method: 'oauth-personal',
    googleSignIn: { personal: true, business: false },
    apiKey: { available: false, source: null },
    adc: { available: false, project: null },
    agyVersion: null
  },
  switchTo: noop,
  signInWithGoogle: noop,
  openSettings: noop,
  refresh: noop
}

export const FIELD_BASE = {
  disabled: false,
  hasPty: true,
  canSend: true,
  autocomplete: { mode: 'none' as const },
  mentionFiles: { files: [], loading: false, failed: false },
  activeSuggestion: 0,
  notices: [],
  attachDisabled: false,
  dictationDisabled: false,
  isDictating: false,
  isDictationHoldMode: false,
  imeEnterGesture: ime,
  onDraftChange: noop,
  onTextareaSelect: noop,
  onKeyDown: noop,
  onImeSettled: noop,
  onPaste: noop,
  pickerListboxId: 'fixture-single-row-picker',
  onChoosePickerItem: noop,
  onRetrySkills: noop,
  onChooseMentionFile: noop,
  onRemoveImageAttachment: noop,
  onAttach: noop,
  onDictationToggle: noop,
  onDictationHoldStart: noop,
  onDictationHoldEnd: noop,
  onSend: noop,
  onStop: noop,
  sessionOptionsSurface: SURFACE,
  sessionOptionsSnapshot: SNAPSHOT,
  contextUsage: USAGE,
  agent: 'claude',
  singleRowLayout: true
}

export function makeSingleRowStore(
  checkout: string,
  branch: string,
  hostId: 'local' | `ssh:${string}`,
  folder: boolean
) {
  const repo: Repo = {
    id: 'single-row-repo',
    path: '/preview/demo-git',
    displayName: checkout,
    badgeColor: '',
    addedAt: 1,
    kind: folder ? 'folder' : 'git',
    executionHostId: hostId
  }
  const ws: Worktree = {
    id: `${repo.id}::${repo.path}`,
    repoId: repo.id,
    hostId,
    instanceId: 'single-row-instance',
    path: repo.path,
    displayName: checkout,
    branch: folder ? '' : branch,
    head: folder ? '' : '6c21a7f1b26f',
    isBare: false,
    isMainWorktree: true,
    comment: '',
    linkedIssue: null,
    linkedPR: null,
    linkedLinearIssue: null,
    isArchived: false,
    isUnread: false,
    isPinned: false,
    sortOrder: 0,
    lastActivityAt: 1
  }
  return {
    repos: [repo],
    worktreesByRepo: { [repo.id]: [ws] },
    unifiedTabsByWorktree: {
      [ws.id]: [
        {
          id: SINGLE_ROW_TAB,
          entityId: 'single-row-session',
          contentType: 'agent-session' as const,
          agentSessionAgent: 'claude' as const,
          worktreeId: ws.id,
          groupId: 'preview',
          executionHostId: hostId,
          label: 'Chat',
          customLabel: null,
          color: null,
          sortOrder: 0,
          createdAt: 1
        }
      ]
    }
  }
}
