import { useMemo, useState } from 'react'
import { Check, SlidersHorizontal } from 'lucide-react'
import {
  Command,
  CommandInput,
  CommandList,
  CommandItem,
  CommandEmpty
} from '@/components/ui/command'
import { Button } from '@/components/ui/button'
import { AgentVariantIcon } from '@/components/agent/icons/AgentVariantIcon'
import { useTranslate } from '@/i18n/use-translate'
import { isTuiAgent } from '../../../../../../../shared/agent-launch/catalog/tui-agent-config'
import {
  agentPickerDraft,
  type AgentPickerDraft,
  type AgentPickerEntry
} from '../../../../../../../shared/agent-launch/picker/agent-launch-picker'
import { agentPickerModels } from '../../../../../../../shared/agent-launch/picker/agent-launch-picker-catalog'
import { applyAgentPickerEdit } from '../../../../../../../shared/agent-launch/picker/agent-launch-picker-edits'
import {
  nativeChatModelSearchMatcher,
  nativeChatModelSearchText
} from '../../../../../../../shared/native-chat/input/session-options/native-chat-model-search'

export function GlassModelName({ agent, label }: { agent?: string | null; label: string }) {
  const t = useTranslate()
  const routed = agent === 'antigravity' && /claude|opus|sonnet|haiku/i.test(label)
  const brand = routed ? 'claude' : agent
  return (
    <>
      {brand && isTuiAgent(brand) && (
        <span data-osp-part="brand" aria-hidden>
          <AgentVariantIcon agent={brand} size={14} />
        </span>
      )}
      <span data-osp-part="model-name">{label}</span>
      {routed && (
        <span data-osp-part="route">
          {t('components.native-chat.composer.antigravityBadge', 'AG')}
        </span>
      )}
    </>
  )
}

export function NativeChatGlassModels({
  entries,
  value,
  disabled,
  advanced,
  onPick,
  onQuery,
  header
}: {
  entries: AgentPickerEntry[]
  value?: AgentPickerDraft
  disabled: boolean
  advanced: () => void
  onPick: (entry: AgentPickerEntry, draft: AgentPickerDraft) => void
  onQuery: (query: string) => void
  header: React.ReactNode
}) {
  const t = useTranslate()
  const [query, setQuery] = useState('')
  const [keyboard, setKeyboard] = useState(false)
  const search = t('components.native-chat.composer.searchModels', 'Search models…')
  const groups = useMemo(
    () =>
      entries.map((entry) => ({
        entry,
        models: agentPickerModels(entry, 'chat').map((model) => ({
          model,
          text: nativeChatModelSearchText([
            entry.agent,
            entry.label,
            entry.agent === 'antigravity' ? 'AG agy' : '',
            ...(entry.aliases ?? []),
            model.id,
            model.label,
            model.description ?? ''
          ])
        }))
      })),
    [entries]
  )
  const matches = nativeChatModelSearchMatcher(query)
  const current = `${value?.agent}:${value?.choices.model}`
  return (
    <Command
      surface="menu"
      className="h-auto min-h-0"
      label={search}
      loop
      shouldFilter={false}
      defaultValue={current}
      data-input={keyboard ? 'kbd' : 'pointer'}
      onKeyDown={() => setKeyboard(true)}
      onPointerMove={() => setKeyboard(false)}
    >
      <CommandInput
        variant="switcher"

        placeholder={search}
        value={query}
        onValueChange={(next) => {
          setQuery(next)
          onQuery(next)
        }}
        trailing={
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label={t('components.native-chat.composer.sessionOptions', 'Session options')}
            onClick={() => {
              onQuery('')
              advanced()
            }}
          >
            <SlidersHorizontal />
          </Button>
        }
      />
      {header}
      <CommandList className="min-h-0 max-h-none">
        <CommandEmpty>
          {t('components.native-chat.composer.noModelsMatch', 'No models match your search.')}
        </CommandEmpty>
        {groups.map(({ entry, models }) => {
          const shown = models.filter(({ model, text }) =>
            matches
              ? matches(text)
              : (!model.hidden && !model.isLegacy) || current === `${entry.agent}:${model.id}`
          )
          if (!shown.length) {
            return null
          }
          return (
            <div key={entry.agent} role="group" aria-label={entry.label} data-service={entry.agent}>
              <div data-osp-part="group-title" aria-hidden>
                {entry.label}
              </div>
              {shown.map(({ model }) => {
                const key = `${entry.agent}:${model.id}`
                return (
                  <CommandItem
                    key={key}
                    value={key}
                    data-current={key === current}
                    disabled={disabled || entry.structuredDefaultsPending || !entry.surfaces.length}
                    title={model.description ?? model.id}
                    onSelect={() => {
                      if (disabled || entry.structuredDefaultsPending || !entry.surfaces.length) {
                        return
                      }
                      const draft =
                        value?.agent === entry.agent ? value : agentPickerDraft(entry, 'chat')
                      onPick(
                        entry,
                        applyAgentPickerEdit(entry, draft, {
                          kind: 'choice',
                          patch: { model: model.id }
                        })
                      )
                    }}
                  >
                    <GlassModelName agent={entry.agent} label={model.label} />
                    <span data-osp-part="check" aria-hidden>
                      <Check size={13} />
                    </span>
                  </CommandItem>
                )
              })}
            </div>
          )
        })}
      </CommandList>
    </Command>
  )
}
