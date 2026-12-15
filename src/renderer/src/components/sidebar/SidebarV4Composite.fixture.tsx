import React, { useState } from 'react'
import { Bell, Plus } from 'lucide-react'
import { useAppStore } from '@/store'
import { acceptedAgentStatuses } from '@/store/slices/agent-status/status-ownership/accepted-agent-statuses'
import { defineFixture } from '../../component-fixtures/component-fixture'
import { getDefaultSettings } from '../../../../shared/orca-profiles/constants'
import { chatPaneKey } from '../../../../shared/agent-session/view/structured-agent-session-projection'
import type { Tab } from '../../../../shared/workspace-layout/tab-groups/tab-types'
import type { AgentStatusEntry } from '../../../../shared/agent-status/contracts/agent-status-types'
import type { Repo } from '../../../../shared/repository/repo-types'
import type { Worktree } from '../../../../shared/worktree/types'
import { setWindowOwnershipSnapshot } from '@/lib/workspace/ownership/window-ownership-client'
import { RepoMark } from '@/components/repo/RepoMark'
import SidebarNav from './chrome/SidebarNav'
import { SidebarSectionHeader } from './SidebarSectionHeader'
import { SectionHeaderCollapseAffordance } from './worktree-list/rows/SectionHeaderCollapseAffordance'
import WorktreeCard from './workspace-card/surface/WorktreeCard'
import {
  clearWorktreeAgentExpansionStateForTests,
  seedWorktreeAgentExpansionStateForTests
} from './workspace-card/activity/worktree-card-agents-expansion-state'

const NOW = Date.now()
const MIN = 60_000
let savedOwnershipApi: typeof window.api.ownership | null | undefined

const makeRepo = (id: string, displayName: string, addedAt: number, badgeColor: string): Repo => ({
  id,
  displayName,
  path: `/demo/${id}`,
  kind: 'git',
  executionHostId: 'local',
  addedAt,
  badgeColor
})

const REPO_SAM = makeRepo('repo-sam', 'SAM-模具', 1, '#e06c64')
const REPO_ORCA = makeRepo('repo-orca', 'Orca Custom', 2, '#a6a04e')
const REPO_SHELL = makeRepo('repo-shell', '纯终端项目', 3, '#569cd6')

const REPO_LIST = [REPO_SAM, REPO_ORCA, REPO_SHELL]
const makeWt = (
  id: string,
  repoId: string,
  displayName: string,
  branch: string,
  isMainWorktree: boolean
): Worktree => ({
  hostId: 'local',
  head: 'abc1234',
  isBare: false,
  comment: '',
  linkedIssue: null,
  linkedPR: null,
  linkedLinearIssue: null,
  isArchived: false,
  isUnread: false,
  isPinned: false,
  sortOrder: 0,
  lastActivityAt: NOW,
  id,
  repoId,
  displayName,
  path: `/demo/${id}`,
  instanceId: id,
  branch,
  isMainWorktree
})

const WT_FEEDBACK = makeWt('wt-feedback', REPO_SAM.id, '工时反馈', 'fix/feedback-hours', false)
const WT_PLAN = makeWt('wt-plan', REPO_SAM.id, '生产计划', 'feat/material-plan', false)
const WT_ORCA_SOLE = makeWt('wt-orca-sole', REPO_ORCA.id, 'Orca Custom', 'Orca Custom', true)
const WT_SHELL = makeWt('wt-shell', REPO_SHELL.id, '终端联调', 'main', true)

const makeChatTab = (
  id: string,
  d: string,
  worktreeId: string,
  agent: 'codex' | 'claude' | 'antigravity',
  label: string,
  sortOrder: number
): Tab => ({
  id,
  entityId: `${d.repeat(8)}-${d.repeat(4)}-4${d.repeat(3)}-8${d.repeat(3)}-${d.repeat(12)}`,
  contentType: 'agent-session',
  agentSessionAgent: agent,
  worktreeId,
  groupId: `${worktreeId}-group`,
  executionHostId: 'local',
  label,
  customLabel: null,
  color: null,
  sortOrder,
  createdAt: NOW - sortOrder * MIN
})

const TAB_CODEX = makeChatTab('tab-codex', '1', WT_FEEDBACK.id, 'codex', '核对工时汇总', 0)
const TAB_CLAUDE = makeChatTab('tab-claude', '2', WT_FEEDBACK.id, 'claude', '确认历史报表范围', 1)
const TAB_AG = makeChatTab('tab-ag', '3', WT_FEEDBACK.id, 'antigravity', '检查汇总边界', 2)
const TAB_PLAN = makeChatTab('tab-plan', '4', WT_PLAN.id, 'claude', '梳理材质来源', 0)
const TAB_ORCA = makeChatTab('tab-orca', '5', WT_ORCA_SOLE.id, 'codex', '预览主题细节', 0)

const PANE_CODEX = chatPaneKey(TAB_CODEX.entityId)
const PANE_AG = chatPaneKey(TAB_AG.entityId)
const PANE_PLAN = chatPaneKey(TAB_PLAN.entityId)
const PANE_ORCA = chatPaneKey(TAB_ORCA.entityId)

const makeEntry = (
  tab: Tab,
  agentType: AgentStatusEntry['agentType'],
  model: string,
  state: AgentStatusEntry['state'],
  minsAgo: number,
  parentPaneKey?: string
): AgentStatusEntry => ({
  paneKey: chatPaneKey(tab.entityId),
  tabId: tab.id,
  worktreeId: tab.worktreeId,
  agentType,
  model,
  state,
  prompt: tab.label,
  updatedAt: NOW - minsAgo * MIN,
  stateStartedAt: NOW - minsAgo * MIN,
  stateHistory: [],
  ...(parentPaneKey
    ? { orchestration: { taskId: `task-${tab.id}`, dispatchId: `disp-${tab.id}`, parentPaneKey } }
    : {})
})

const ENTRIES: AgentStatusEntry[] = [
  makeEntry(TAB_CODEX, 'codex', 'GPT-6.3 Astra', 'working', 1),
  makeEntry(TAB_CLAUDE, 'claude', 'Opus 5.5', 'waiting', 3, PANE_CODEX),
  makeEntry(TAB_AG, 'antigravity', 'Gemini 4 Neon', 'done', 6, PANE_CODEX),
  makeEntry(TAB_PLAN, 'claude', 'Opus 5.5', 'done', 26),
  makeEntry(TAB_ORCA, 'codex', 'GPT-6.3 Astra', 'done', 32)
]

function seedOwnership(projectScoped: boolean, orcaWindowMarker: boolean, orcaId: string): void {
  if (typeof window === 'undefined' || !window.api) {
    return
  }
  if (savedOwnershipApi === undefined) {
    savedOwnershipApi = window.api.ownership ?? null
  }
  const baseOwnership = savedOwnershipApi ?? undefined
  Reflect.set(
    window.api,
    'ownership',
    projectScoped
      ? { ...baseOwnership, windowKey: 'project-1', windowKind: 'project' }
      : baseOwnership
  )
  const claim = projectScoped
    ? {
        windowKey: 'project-1',
        windowNumber: 2,
        claims: [{ kind: 'project' as const, hostId: 'local' as const, repoId: REPO_SAM.id }]
      }
    : orcaWindowMarker
      ? {
          windowKey: 'window-2',
          windowNumber: 2,
          claims: [{ kind: 'workspace' as const, hostId: 'local' as const, workspaceKey: orcaId }]
        }
      : null
  setWindowOwnershipSnapshot(
    { claims: claim ? [claim] : [], ownerByWorkspace: {} },
    { hydrated: Boolean(claim) }
  )
}

const seedExp = (id: string, expanded: boolean, parents: string[]) =>
  seedWorktreeAgentExpansionStateForTests(
    id,
    {
      compactRootListExpanded: expanded,
      expandedLineageParents: new Set(parents),
      expandedIdleChildGroups: new Set()
    },
    'local'
  )

type SidebarView = {
  width: number
  activeWorktreeId: string
  feedbackWt: Worktree
  planWt: Worktree
  orcaWt: Worktree
  projectScoped: boolean
  orcaWindowMarker: boolean
}

function CompositeSidebar({ view }: { view: SidebarView }): React.JSX.Element {
  const [samCollapsed, setSamCollapsed] = useState(false)
  const [orcaCollapsed, setOrcaCollapsed] = useState(false)
  const noop = () => {}
  const header = (repo: Repo, collapsed: boolean, onToggle: () => void) => (
    <div
      className="group relative flex h-7 w-full items-center gap-1.5 px-2.5 text-left"
      data-repo-header-id={repo.id}
      aria-expanded={!collapsed}
    >
      <SectionHeaderCollapseAffordance collapsed={collapsed} onToggle={onToggle} />
      <div className="flex size-4 shrink-0 items-center justify-center rounded-[4px]">
        <RepoMark repo={repo} size="md" />
      </div>
      <div className="min-w-0 flex-1 truncate text-[13px] font-semibold leading-4">
        {repo.displayName}
      </div>
    </div>
  )
  const card = (worktree: Worktree, repo: Repo, marker = false) => (
    <WorktreeCard
      worktree={worktree}
      repo={repo}
      isActive={view.activeWorktreeId === worktree.id}
      hideRepoBadge
      flushSurface
      windowMarkerOwnerKey={marker ? 'window-2' : null}
      windowMarkerLabel={marker ? 'Window 2' : null}
      onActivate={noop}
    />
  )
  return (
    <div
      data-app-left-column=""
      className="flex flex-col bg-worktree-sidebar text-worktree-sidebar-foreground"
      style={{ width: view.width, minHeight: 540 }}
    >
      <SidebarNav projectScoped={view.projectScoped} />
      <SidebarSectionHeader
        title="项目"
        sectionId="projects"
        actions={
          <div className="flex items-center gap-1 text-muted-foreground">
            <Bell className="size-3.5" aria-hidden />
            <Plus className="size-3.5" aria-hidden />
          </div>
        }
      />
      <div data-sidebar-content-shell="" className="flex flex-col gap-1 px-1 pb-3">
        <div>
          {header(REPO_SAM, samCollapsed, () => setSamCollapsed((v) => !v))}
          {!samCollapsed ? (
            <div className="flex flex-col gap-0.5">
              {card(view.feedbackWt, REPO_SAM)}
              {card(view.planWt, REPO_SAM)}
            </div>
          ) : null}
        </div>
        {view.projectScoped ? null : (
          <>
            <div className="pt-2">
              {header(REPO_ORCA, orcaCollapsed, () => setOrcaCollapsed((v) => !v))}
              {!orcaCollapsed ? card(view.orcaWt, REPO_ORCA, view.orcaWindowMarker) : null}
            </div>
            <div className="pt-2">
              {header(REPO_SHELL, false, noop)}
              {card(WT_SHELL, REPO_SHELL)}
            </div>
          </>
        )}
      </div>
    </div>
  )
}

function makeCompositeFixture(
  opts: {
    width?: number
    mode?: 'compact' | 'full'
    expandParent?: boolean
    activeWorktreeId?: string
    activeTabType?: 'agent-session' | 'terminal'
    collapseSoleRoot?: boolean
    soleBranch?: string
    soleComment?: string
    planBranch?: string
    showAgentModels?: boolean
    mainRepro?: boolean
    projectScoped?: boolean
    orcaWindowMarker?: boolean
  } = {}
) {
  const width = opts.width ?? 312
  const mode = opts.mode ?? 'compact'
  const activeWorktreeId = opts.activeWorktreeId ?? WT_FEEDBACK.id
  const activeTabType = opts.activeTabType ?? 'agent-session'
  const feedbackWt = opts.mainRepro
    ? { ...WT_FEEDBACK, displayName: 'main', branch: 'main', isMainWorktree: true }
    : WT_FEEDBACK
  const planWt = opts.planBranch ? { ...WT_PLAN, branch: opts.planBranch } : WT_PLAN
  const orcaWt = {
    ...WT_ORCA_SOLE,
    branch: opts.soleBranch ?? WT_ORCA_SOLE.branch,
    comment: opts.soleComment ?? WT_ORCA_SOLE.comment
  }
  const codexTab = opts.mainRepro
    ? { ...TAB_CODEX, label: '核对模具工时汇总与部门口径差异' }
    : TAB_CODEX
  const child1Tab = opts.mainRepro
    ? { ...TAB_CLAUDE, agentSessionAgent: 'codex' as const, label: '确认历史工时报表跨月边界范围' }
    : TAB_CLAUDE
  const child2Tab = opts.mainRepro ? { ...TAB_AG, label: '检查工时汇总边界与异常单据' } : TAB_AG
  const entries = opts.mainRepro
    ? [
        makeEntry(codexTab, 'codex', 'gpt-5.3-codex-high', 'working', 1),
        makeEntry(child1Tab, 'codex', 'gpt-5.3-codex-high', 'waiting', 3, PANE_CODEX),
        makeEntry(child2Tab, 'antigravity', 'Gemini 4 Neon', 'done', 6, PANE_CODEX),
        makeEntry(TAB_PLAN, 'claude', 'claude-opus-5-5', 'done', 26),
        makeEntry(TAB_ORCA, 'codex', 'gpt-5.3-codex-high', 'done', 32)
      ]
    : ENTRIES
  const view: SidebarView = {
    width,
    activeWorktreeId,
    feedbackWt,
    planWt,
    orcaWt,
    projectScoped: Boolean(opts.projectScoped),
    orcaWindowMarker: Boolean(opts.orcaWindowMarker)
  }
  return defineFixture({
    width,
    setup: () => {
      seedOwnership(view.projectScoped, view.orcaWindowMarker, orcaWt.id)
      clearWorktreeAgentExpansionStateForTests()
      if (opts.expandParent ?? true) {
        seedExp(feedbackWt.id, true, [PANE_CODEX])
      }
      if (opts.collapseSoleRoot) {
        seedExp(orcaWt.id, false, [])
      }
      useAppStore.setState((state) => ({
        settings: {
          ...getDefaultSettings('/home/fixture'),
          experimentalAppRail: false,
          showTasksButton: true,
          showAutomationsButton: true,
          showMobileButton: true,
          experimentalNewWorktreeCardStyle: true
        },
        repos: REPO_LIST,
        worktreesByRepo: {
          [REPO_SAM.id]: [feedbackWt, planWt],
          [REPO_ORCA.id]: [orcaWt],
          [REPO_SHELL.id]: [WT_SHELL]
        },
        activeWorktreeId,
        activeTabType,
        activeTabId: activeTabType === 'agent-session' ? codexTab.id : null,
        unifiedTabsByWorktree: {
          [feedbackWt.id]: [codexTab, child1Tab, child2Tab],
          [planWt.id]: [TAB_PLAN],
          [orcaWt.id]: [TAB_ORCA],
          [WT_SHELL.id]: []
        },
        activeTabByWorktree: {
          [feedbackWt.id]: codexTab.id,
          [planWt.id]: TAB_PLAN.id,
          [orcaWt.id]: TAB_ORCA.id
        },
        agentStatusByPaneKey: acceptedAgentStatuses(entries.map((e) => [e.paneKey, e])),
        acknowledgedAgentsByPaneKey: { [PANE_PLAN]: NOW, [PANE_ORCA]: 0, [PANE_AG]: 0 },
        agentActivityDisplayMode: mode,
        showAgentModels: opts.showAgentModels ?? false,
        worktreeCardProperties: ['status', 'branch', 'comment', 'pr', 'inline-agents'],
        getActiveTab: (wtId: string) =>
          wtId === feedbackWt.id && activeTabType === 'agent-session'
            ? codexTab
            : state.getActiveTab(wtId)
      }))
    },
    render: () => <CompositeSidebar view={view} />
  })
}

export const compactExpanded312 = makeCompositeFixture()
export const compactCollapsed312 = makeCompositeFixture({ expandParent: false })
export const fullExpanded312 = makeCompositeFixture({ mode: 'full' })
export const compactNarrow240 = makeCompositeFixture({ width: 240 })
export const pureTerminalActive312 = makeCompositeFixture({
  expandParent: false,
  activeWorktreeId: WT_SHELL.id,
  activeTabType: 'terminal'
})
export const sameNameSafeguards312 = makeCompositeFixture({
  collapseSoleRoot: true,
  planBranch: 'SAM-模具'
})
export const sameNameWithMeta312 = makeCompositeFixture({
  soleBranch: 'feat/sidebar-v4',
  soleComment: '待核对 PR'
})
export const mainReproModelsOnCompact312 = makeCompositeFixture({
  showAgentModels: true,
  mainRepro: true
})
export const mainReproModelsOnFull312 = makeCompositeFixture({
  mode: 'full',
  showAgentModels: true,
  mainRepro: true
})
export const mainReproModelsOffCompact312 = makeCompositeFixture({
  showAgentModels: false,
  mainRepro: true
})
export const mainReproModelsOnNarrow240 = makeCompositeFixture({
  width: 240,
  showAgentModels: true,
  mainRepro: true
})
export const projectWindow312 = makeCompositeFixture({ projectScoped: true })
export const windowMarker312 = makeCompositeFixture({ orcaWindowMarker: true })
