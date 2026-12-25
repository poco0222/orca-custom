import '../native-chat-tool-flow.css'
import { useMemo, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import {
  isToolCallBlock,
  isToolResultBlock,
  type NativeChatBlock,
  type NativeChatToolResultBlock
} from '../../../../../../shared/native-chat/native-chat-types'
import {
  NativeChatCommandMetadata,
  NativeChatSearchResults,
  NativeChatToolName
} from './NativeChatToolAnnotations'
import { NativeChatToolIcon } from './NativeChatToolIcon'
import { NativeChatToolFileTarget } from './NativeChatToolFileTarget'
import { NativeChatDiffView } from '../diffs/NativeChatDiffView'
import { NativeChatHighlightedCode } from '../../markdown/code/NativeChatHighlightedCode'
import { nativeChatToolRowVerb } from './native-chat-tool-line-label'
import { NATIVE_CHAT_TOOL_ACTIVITY_COPY } from '../../../../../../shared/native-chat/tools/native-chat-tool-activity'
import { nativeChatToolLineView } from '../../../../../../shared/native-chat/tools/native-chat-tool-line-view'
import type { NativeChatWebSearchResult } from '../../../../../../shared/native-chat/tools/native-chat-tool-identity'
import {
  diffFromText,
  diffFromToolCall
} from '../../../../../../shared/native-chat/tools/native-chat-diff'
import { NativeChatExpandable } from '../../messages/disclosure/NativeChatExpandable'
import { useNativeChatDisclosure } from '../../messages/disclosure/native-chat-disclosure-store'
import { NativeChatToolOutput } from './NativeChatToolOutput'

const TARGET_CLASS =
  'min-w-0 truncate text-chat-foreground transition-colors group-hover/tool-line:text-chat-foreground-strong'

/** Mount detail separately so collapsed rows do no diff work. */
function ToolLineDetail({
  block,
  body,
  fullCommand,
  commandLanguage,
  filePath,
  subject,
  results,
  className
}: {
  block: NativeChatBlock
  body: NativeChatToolResultBlock | undefined
  fullCommand: string | null
  commandLanguage: string | null
  /** The file a lone step names, which its row only shortens. */
  filePath: string | null
  /** What any other lone step acted on. */
  subject: string | null
  results: NativeChatWebSearchResult[]
  className: string
}): React.JSX.Element {
  const diff = isToolCallBlock(block)
    ? diffFromToolCall(block.name, block.input)
    : isToolResultBlock(block)
      ? diffFromText(block.output)
      : null
  const showsCommand = !diff && fullCommand !== null
  return (
    <div className={cn('space-y-1.5 pt-1 pb-2.5', className)}>
      {results.length > 0 ? <NativeChatSearchResults results={results} /> : null}
      {diff ? <NativeChatDiffView lines={diff} /> : null}
      {showsCommand || filePath || subject || body ? (
        <div data-flow-tool="panel" className="flex flex-col gap-1.5">
          {showsCommand ? (
            <pre
              data-native-chat-code-content
              className="max-h-64 overflow-auto whitespace-pre-wrap break-words font-mono text-chat-code text-chat-foreground scrollbar-sleek"
            >
              {commandLanguage ? (
                <NativeChatHighlightedCode code={fullCommand} language={commandLanguage} />
              ) : (
                fullCommand
              )}
            </pre>
          ) : null}
          {filePath ? (
            <div className="font-mono text-chat-code [overflow-wrap:anywhere]">
              <NativeChatToolFileTarget
                path={filePath}
                label={filePath}
                className="text-chat-foreground"
              />
            </div>
          ) : null}
          {subject ? (
            <div className="font-mono text-chat-code text-chat-foreground [overflow-wrap:anywhere]">
              {subject}
            </div>
          ) : null}
          {body ? (
            <NativeChatToolOutput
              body={body}
              live={isToolCallBlock(block) && block.state === 'running'}
            />
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

/** A tool sentence with its output behind its own remembered disclosure. */
export function NativeChatToolLine({
  block,
  result,
  disclosureKey,
  solo = false
}: {
  block: NativeChatBlock
  /** Pair output with its call instead of adding a separate Result row. */
  result?: NativeChatToolResultBlock
  /** Identity this line's open state is remembered under while it is unmounted. */
  disclosureKey?: string
  /** The run's only row: the run's header is its row, so opening the run shows its detail. */
  solo?: boolean
}): React.JSX.Element | null {
  const t = useTranslate()
  // A second call only adds this line's own row; the detail being read stays mounted and as it was.
  const [wasSolo, setWasSolo] = useState(solo)
  if (solo && !wasSolo) {
    setWasSolo(true)
  }
  const { open, setOpen: setExpanded } = useNativeChatDisclosure(disclosureKey, wasSolo)
  const expanded = solo || open

  const view = useMemo(
    () =>
      isToolCallBlock(block) || isToolResultBlock(block)
        ? nativeChatToolLineView(block, result)
        : null,
    [block, result]
  )
  const isCall = isToolCallBlock(block)
  if (!view) {
    return null
  }
  const name = isCall
    ? block.name
    : t('components.native-chat.tool.result', NATIVE_CHAT_TOOL_ACTIVITY_COPY.result)
  const { label: sharedLabel, body, resultPreview, failed, results } = view
  const label = sharedLabel && {
    ...sharedLabel,
    verb: sharedLabel.verb === null ? null : nativeChatToolRowVerb(sharedLabel.verb, t)
  }
  // A call opens to its output; its arguments are the row's own words, bar a shortened command.
  const fullCommand = label?.commandDetail ?? (wasSolo ? (label?.fullCommand ?? null) : null)
  const filePath = wasSolo ? (label?.filePath ?? null) : null
  // A call without arguments is titled by its empty object.
  const title = label?.title === '{}' ? null : label?.title || null
  const subject = wasSolo && !fullCommand && !filePath ? title : null
  const hasDetail = view.hasDetail || Boolean(fullCommand ?? filePath ?? subject)
  const commandAlone = label?.command === true && label.verb !== null && label.target.length > 0

  return (
    <div>
      {solo ? null : (
        <button
          type="button"
          data-flow-disclosure={hasDetail ? '' : undefined}
          onClick={() => hasDetail && setExpanded(!expanded)}
          className={cn(
            'group/tool-line flex min-h-7.5 w-full items-center gap-1.5 rounded-md text-left font-sans text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
            hasDetail ? 'cursor-pointer' : 'cursor-default'
          )}
          aria-expanded={hasDetail ? expanded : undefined}
        >
          {isCall ? (
            <NativeChatToolIcon
              mcpIdentity={block.mcpIdentity}
              rowWord={name}
              input={block.input}
              className={failed ? 'text-destructive/70' : 'text-chat-foreground-faint'}
            />
          ) : (
            /* Translated result labels identify no tool category; reserve an empty slot for alignment. */
            <span aria-hidden className="size-3.5 shrink-0" />
          )}
          {label?.verb && label.verb !== name ? <span className="sr-only">{name} </span> : null}
          {commandAlone ? (
            // The run's header already says these ran; the row is the command itself.
            <span className="sr-only">{label?.verb} </span>
          ) : (
            <span
              className={cn(
                'text-chat-foreground-faint transition-colors group-hover/tool-line:text-chat-foreground',
                label?.verb ? 'shrink-0' : 'min-w-0 truncate'
              )}
            >
              {label?.verb ??
                (isCall ? (
                  <NativeChatToolName name={name} mcpIdentity={block.mcpIdentity} />
                ) : (
                  name
                ))}
            </span>
          )}
          {label?.filePath ? (
            <NativeChatToolFileTarget
              path={label.filePath}
              label={label.target}
              className={TARGET_CLASS}
            />
          ) : (label?.target ?? resultPreview) ? (
            <span className={TARGET_CLASS} title={label?.title ?? resultPreview}>
              {label?.target ?? resultPreview}
            </span>
          ) : null}
          <span className="ml-auto flex shrink-0 items-center gap-1.5 pl-2">
            {isCall ? <NativeChatCommandMetadata block={block} /> : null}
            {hasDetail ? (
              <ChevronRight
                className={cn(
                  'size-3.5 shrink-0 text-chat-foreground-faint transition-transform motion-reduce:transition-none',
                  expanded && 'rotate-90'
                )}
              />
            ) : null}
          </span>
        </button>
      )}
      {hasDetail ? (
        <NativeChatExpandable open={expanded} flow>
          <ToolLineDetail
            block={block}
            body={body}
            fullCommand={fullCommand}
            commandLanguage={label?.commandLanguage ?? null}
            filePath={filePath}
            subject={subject}
            results={results}
            // Both columns start where the header's words do.
            className={wasSolo ? 'ml-1' : 'ml-5'}
          />
        </NativeChatExpandable>
      ) : null}
    </div>
  )
}
