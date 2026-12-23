import React, { useId, useState } from 'react'
import type { DashboardAgentRow } from '@/components/dashboard/rows/dashboard-agent-row'
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card'
import { findStructuredAgentSessionReadOwner } from '@/components/native-chat/session/structured/read/structured-agent-session-read-owner-registry'
import { structuredAgentSessionOwnerForTab } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { structuredChatTabById } from '@/lib/agent-session/tab-identity/structured-chat-tab-index'
import { useAppStore } from '@/store'
import { useTranslate } from '@/i18n/use-translate'
import { defaultAgentChatLabel } from '../../../../../../shared/agent-session/conversation-naming/agent-session-chat-label'
import { chatPaneKey } from '../../../../../../shared/agent-session/view/structured-agent-session-projection'
import { agentMessageDisplayText } from '../../../../../../shared/agent-session/view/messages/agent-message-display-text'
import { isRootAgentJournalItem } from '../../../../../../shared/agent-session/journal/agent-session-journal-producer'
import { isAgentSessionContextClear } from '../../../../../../shared/agent-session/conversation-context/agent-session-context-clear'
import { getOrcaDispatchBriefPointerDispatchId } from '../../../../../../shared/orchestration/workers/orca-dispatch-status-prompt'
import { buildOrchestrationTaskDisplayMetadata } from '../../../../../../shared/orchestration/orchestration-task-display'
import { workerSelection } from '../../../../../../shared/orchestration/workers/worker-settings'
import {
  getAgentRowPrimaryText,
  getOrcaDispatchTaskId,
  orchestrationLabelsMatchLiveDispatch
} from '../../../../../../shared/agent-status/presentation/agent-row-primary-text'

const CLAUDE_FAMILIES = ['opus', 'sonnet', 'fable', 'haiku']
const MODEL_FAMILIES = new Set([
  'astra',
  'sol',
  'terra',
  'luna',
  ...CLAUDE_FAMILIES,
  'neon',
  'carbon',
  'helium',
  'hydrogen'
])
// Vendor words, versions, variants and effort suffixes; anything else keeps the model as written.
const MODEL_NOISE =
  /^(?:gpt|claude|gemini|pro|orchestrator|thinking|latest|preview|1m|\d+(?:\.\d+)*|none|minimal|low|medium|high|xhigh|max)$/

/** The family name without its generation: "gpt-6.3-astra" is Astra, "claude-opus-5-5[1m]" is Opus. */
export function shortModel(model: string): string {
  const words = model
    .toLowerCase()
    .split(/[^a-z0-9.]+/)
    .filter(Boolean)
  const families = words.filter((w) => MODEL_FAMILIES.has(w))
  if (families.length > 1 || !words.every((w) => MODEL_FAMILIES.has(w) || MODEL_NOISE.test(w))) {
    return model
  }
  const family =
    families[0] ?? (words.includes('gemini') && words.includes('orchestrator') ? 'carbon' : null)
  return family ? family[0].toUpperCase() + family.slice(1) : model
}

/** A tree main row takes only the model prefix, never the delegation title rewrite. */
export function sidebarMainTitle(agent: DashboardAgentRow, title: string, showModel: boolean) {
  const model = agent.entry.model?.trim()
  return showModel && model && agent.rowSource !== 'subagent'
    ? { name: shortModel(model), title }
    : null
}

function localChatTab(agent: DashboardAgentRow) {
  const state = useAppStore.getState()
  const tab = structuredChatTabById(state.unifiedTabsByWorktree, agent.tab.worktreeId, agent.tab.id)
  return tab &&
    chatPaneKey(tab.entityId) === agent.paneKey &&
    structuredAgentSessionOwnerForTab(state, tab) === 'local'
    ? tab
    : undefined
}

/** A local chat's name is kept current by its host, so its row reads the same as its tab. */
function showsLocalChatName(agent: DashboardAgentRow, conversationName: string): boolean {
  const tab = localChatTab(agent)
  return (
    tab !== undefined &&
    conversationName !== defaultAgentChatLabel(tab.agentSessionAgent ?? agent.agentType)
  )
}

function liveDispatchLabel({ entry }: DashboardAgentRow): string {
  return orchestrationLabelsMatchLiveDispatch(entry)
    ? entry.orchestration?.displayName?.trim() || entry.orchestration?.taskTitle?.trim() || ''
    : ''
}

export function sidebarChildTitle(
  agent: DashboardAgentRow,
  conversationName: string,
  userNamed: boolean,
  showModel: boolean
) {
  const model = (agent.childRow ? agent.childRow.model : agent.entry.model)?.trim()
  const name = showModel && model ? shortModel(model) : ''
  const { prompt } = agent.entry
  // A reused terminal or remote chat can keep its first generated name. Replacing it requires a
  // matching ID, even though the shared matcher also accepts truncated legacy prompts.
  if (
    !name ||
    userNamed ||
    agent.childRow ||
    !orchestrationLabelsMatchLiveDispatch(agent.entry) ||
    (!getOrcaDispatchTaskId(prompt) && !getOrcaDispatchBriefPointerDispatchId(prompt)) ||
    showsLocalChatName(agent, conversationName)
  ) {
    return { name, title: conversationName }
  }
  const currentLabel = liveDispatchLabel(agent)
  const title = currentLabel || conversationName
  // Drop only a matching salutation, never rewrite an unrelated task or an authored name.
  const lead = title.match(
    /^(?:(?:GPT|Claude|Gemini)\s+)?(Astra|Sol|Terra|Luna|Opus|Sonnet|Fable|Haiku|Neon|Carbon|Helium|Hydrogen|Claude)(?:\s*[（(](?:none|minimal|low|medium|high|xhigh|max)[）)])?\s*[,，:：、]\s*(?:(?:low|medium|high|xhigh|max)\s*[,，:：、]\s*)?(?:请(?:按以下要求|独立)?[：:]?)?\s*/i
  )
  const rest = lead && title.slice(lead[0].length)
  const preview = !currentLabel && getAgentRowPrimaryText({ prompt })
  if (
    !rest ||
    !(
      lead[1].toLowerCase() === name.toLowerCase() ||
      (lead[1].toLowerCase() === 'claude' && CLAUDE_FAMILIES.includes(name.toLowerCase()))
    ) ||
    (preview && !preview.startsWith(title.replace(/\.\.\.$/, '')))
  ) {
    return { name, title }
  }
  return {
    name,
    title: rest.split(/[，。；\n]/, 1)[0].trim() || rest
  }
}

// Only the task already held by this local chat. Never fetch a brief or advance read state on hover.
function loadedTask(agent: DashboardAgentRow) {
  const ctx = agent.entry.orchestration
  if (
    agent.childRow ||
    !ctx?.dispatchId ||
    !ctx.taskId ||
    !orchestrationLabelsMatchLiveDispatch(agent.entry)
  ) {
    return
  }
  const tab = localChatTab(agent)
  if (!tab) {
    return
  }
  const items = findStructuredAgentSessionReadOwner(tab.entityId, { kind: 'local' })?.getSnapshot()
    .state.items
  if (!items) {
    return
  }
  for (let i = items.length - 1; i >= 0; i--) {
    const { body, shortened } = items[i]
    if (isAgentSessionContextClear(body)) {
      return
    }
    if (body.kind !== 'message' || body.role !== 'user' || !isRootAgentJournalItem(items[i])) {
      continue
    }
    const source = body.from?.orchestration
    if (source?.message === 'mail-notice') {
      continue
    }
    if (
      shortened ||
      source?.message !== 'task' ||
      source.taskId !== ctx.taskId ||
      source.dispatchId !== ctx.dispatchId
    ) {
      return
    }
    const text = body.blocks.find((b) => b.type === 'text')?.text
    const task = agentMessageDisplayText(body.blocks, body.from)
    if (!task || !text || getOrcaDispatchTaskId(text) !== ctx.taskId) {
      return
    }
    const header = text.slice(0, Math.min(1024, text.length - task.length))
    const config = header.match(
      /^Configured (?:model=(\S+) ?)?(?:effort=(\S+))?\. If asked, quote these settings without guessing\.\r?$/m
    )
    return { task, ...workerSelection({ model: config?.[1], effort: config?.[2] }) }
  }
  return undefined
}

/** The current dispatch's name, unless the title or the task text already shows it. */
function unshownDispatchLabel(agent: DashboardAgentRow, title: string, task: string): string {
  const label = agent.childRow ? '' : liveDispatchLabel(agent)
  const shown =
    ` · ${title} · `.includes(` · ${label} · `) ||
    label === buildOrchestrationTaskDisplayMetadata({ spec: task }).taskTitle
  return shown ? '' : label
}

function TaskDetails({
  agent,
  showModel,
  title
}: {
  agent: DashboardAgentRow
  showModel: boolean
  title: string
}) {
  const t = useTranslate()
  const loaded = loadedTask(agent)
  const model = (agent.childRow ? agent.childRow.model : agent.entry.model)?.trim() || loaded?.model
  const summary = agent.childRow
    ? agent.childRow.name || title
    : getAgentRowPrimaryText({ prompt: agent.entry.prompt }) || title
  const task = loaded?.task ?? summary
  const dispatchLabel = unshownDispatchLabel(agent, title, task)
  return (
    <>
      {title !== task && <div className="font-medium">{title}</div>}
      {dispatchLabel && (
        <div>
          {t('sidebar.childDetails.dispatchName', 'Current dispatch')} · {dispatchLabel}
        </div>
      )}
      {showModel && model && (
        <div>
          {t('components.native-chat.composer.model', 'Model')} · {model}
        </div>
      )}
      {showModel && loaded?.effort && (
        <div>
          {t('sidebar.childDetails.configuredEffort', 'Configured effort')} · {loaded.effort}
        </div>
      )}
      <div className="mt-1 text-muted-foreground">
        {loaded
          ? t('sidebar.childDetails.originalTask', 'Original task')
          : t('sidebar.childDetails.taskPreview', 'Task preview')}
      </div>
      <div className="whitespace-pre-wrap">{task}</div>
    </>
  )
}

export function SidebarChildDetails({
  agent,
  showModel,
  title,
  children
}: {
  agent: DashboardAgentRow
  showModel: boolean
  title: string
  children: React.ReactElement
}) {
  const id = useId()
  const [open, setOpen] = useState(false)
  return (
    <HoverCard open={open} onOpenChange={setOpen} openDelay={350}>
      <HoverCardTrigger
        asChild
        aria-describedby={open ? id : undefined}
        onKeyDown={(event) => {
          if (!open || !['PageUp', 'PageDown'].includes(event.key)) {
            return
          }
          const pane = document.getElementById(id)
          if (pane && pane.scrollHeight > pane.clientHeight) {
            event.preventDefault()
            event.stopPropagation()
            pane.scrollBy(0, (event.key === 'PageUp' ? -1 : 1) * pane.clientHeight * 0.8)
          }
        }}
      >
        {children}
      </HoverCardTrigger>
      <HoverCardContent
        side="right"
        variant="row-details"
        id={id}
        role="tooltip"
        data-sidebar-child-details=""
        className="w-[300px] max-w-[calc(100vw-2rem)] max-h-[min(24rem,var(--radix-hover-card-content-available-height))]"
      >
        <TaskDetails agent={agent} showModel={showModel} title={title} />
      </HoverCardContent>
    </HoverCard>
  )
}
