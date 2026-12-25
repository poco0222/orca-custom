import {
  NativeChatHeldTextSessionContext,
  NativeChatReplyRevealsContext,
  NativeChatSaveFallbackContext,
  useNativeChatHeldReveals
} from '../../markdown/native-chat-reply-reveals'
import type { NativeChatTranscriptRowContext } from '../rows/NativeChatTranscriptRow'
import { useId, type ReactNode } from 'react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { translate } from '@/i18n/i18n'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import type { AgentSessionTurnRetryActivity } from '../../../../../../shared/agent-session/agent-session-wire'
import type { NativeChatLiveLine } from '../../../../../../shared/native-chat/transcript/row-content/native-chat-live-line'
import { nativeChatReasoningDisclosureKey } from '../../../../../../shared/native-chat/transcript/row-content/native-chat-reasoning-row'
import { NativeChatCompactionRow } from '../notices/NativeChatCompactionRow'
import { describeNativeChatRetryStatus } from '../../../../../../shared/native-chat/transcript/turns/native-chat-retry-status'
import {
  describeNativeChatActiveTurnLabel,
  type NativeChatActiveTurnLabel
} from '../../../../../../shared/native-chat/transcript/turns/native-chat-turn-status'
import {
  NativeChatReasoningBody,
  NativeChatReasoningChevron
} from './NativeChatReasoningDisclosure'
import { useNativeChatDisclosure } from '../disclosure/native-chat-disclosure-store'
import { cn } from '@/lib/class-names'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { useRetryCountdownSeconds } from './use-retry-countdown-seconds'
import '../../tools/flow/native-chat-flow-wave.css'
import { NativeChatFlowWaveLayer } from '../../tools/flow/NativeChatFlowWaveLayer'
import { useNativeChatFlowWave } from '../../tools/flow/use-native-chat-flow-wave'

// Literal keys with literal fallbacks: a dynamic key registers no catalog reference.
function statusLabel(
  key: Extract<NativeChatActiveTurnLabel, { source: 'status' }>['key'],
  t: Translate = translate
): string {
  switch (key) {
    case 'thinking':
      return t('components.native-chat.status.thinking', 'Thinking')
    case 'stopping':
      return t('components.native-chat.status.stopping', 'Stopping…')
    case 'working':
      return t('components.native-chat.status.working', 'Working…')
  }
}

function retryStatusLabel(
  retry: AgentSessionTurnRetryActivity,
  remainingSeconds: number,
  t: Translate = translate
): string {
  const { key, params } = describeNativeChatRetryStatus(retry, remainingSeconds)
  switch (key) {
    case 'rateLimitedRetryingInAttempts':
      return t(
        'components.native-chat.status.rateLimitedRetryingInAttempts',
        'Rate limited · retrying in {{duration}} ({{attempt}}/{{maxAttempts}})',
        params
      )
    case 'rateLimitedRetryingIn':
      return t(
        'components.native-chat.status.rateLimitedRetryingIn',
        'Rate limited · retrying in {{duration}}',
        params
      )
    case 'rateLimitedRetryingAttempts':
      return t(
        'components.native-chat.status.rateLimitedRetryingAttempts',
        'Rate limited · retrying ({{attempt}}/{{maxAttempts}})',
        params
      )
    case 'rateLimitedRetrying':
      return t('components.native-chat.status.rateLimitedRetrying', 'Rate limited · retrying')
    case 'serverBusyRetryingInAttempts':
      return t(
        'components.native-chat.status.serverBusyRetryingInAttempts',
        'Server busy · retrying in {{duration}} ({{attempt}}/{{maxAttempts}})',
        params
      )
    case 'serverBusyRetryingIn':
      return t(
        'components.native-chat.status.serverBusyRetryingIn',
        'Server busy · retrying in {{duration}}',
        params
      )
    case 'serverBusyRetryingAttempts':
      return t(
        'components.native-chat.status.serverBusyRetryingAttempts',
        'Server busy · retrying ({{attempt}}/{{maxAttempts}})',
        params
      )
    case 'serverBusyRetrying':
      return t('components.native-chat.status.serverBusyRetrying', 'Server busy · retrying')
    case 'connectionProblemRetryingInAttempts':
      return t(
        'components.native-chat.status.connectionProblemRetryingInAttempts',
        'Connection problem · retrying in {{duration}} ({{attempt}}/{{maxAttempts}})',
        params
      )
    case 'connectionProblemRetryingIn':
      return t(
        'components.native-chat.status.connectionProblemRetryingIn',
        'Connection problem · retrying in {{duration}}',
        params
      )
    case 'connectionProblemRetryingAttempts':
      return t(
        'components.native-chat.status.connectionProblemRetryingAttempts',
        'Connection problem · retrying ({{attempt}}/{{maxAttempts}})',
        params
      )
    case 'connectionProblemRetrying':
      return t(
        'components.native-chat.status.connectionProblemRetrying',
        'Connection problem · retrying'
      )
    case 'temporaryErrorRetryingInAttempts':
      return t(
        'components.native-chat.status.temporaryErrorRetryingInAttempts',
        'Temporary error · retrying in {{duration}} ({{attempt}}/{{maxAttempts}})',
        params
      )
    case 'temporaryErrorRetryingIn':
      return t(
        'components.native-chat.status.temporaryErrorRetryingIn',
        'Temporary error · retrying in {{duration}}',
        params
      )
    case 'temporaryErrorRetryingAttempts':
      return t(
        'components.native-chat.status.temporaryErrorRetryingAttempts',
        'Temporary error · retrying ({{attempt}}/{{maxAttempts}})',
        params
      )
    case 'temporaryErrorRetrying':
      return t('components.native-chat.status.temporaryErrorRetrying', 'Temporary error · retrying')
    case 'temporaryErrorWithHttpStatusRetryingInAttempts':
      return t(
        'components.native-chat.status.temporaryErrorWithHttpStatusRetryingInAttempts',
        'Temporary error · retrying in {{duration}} ({{attempt}}/{{maxAttempts}}) (HTTP {{httpStatus}})',
        params
      )
    case 'temporaryErrorWithHttpStatusRetryingIn':
      return t(
        'components.native-chat.status.temporaryErrorWithHttpStatusRetryingIn',
        'Temporary error · retrying in {{duration}} (HTTP {{httpStatus}})',
        params
      )
    case 'temporaryErrorWithHttpStatusRetryingAttempts':
      return t(
        'components.native-chat.status.temporaryErrorWithHttpStatusRetryingAttempts',
        'Temporary error · retrying ({{attempt}}/{{maxAttempts}}) (HTTP {{httpStatus}})',
        params
      )
    case 'temporaryErrorWithHttpStatusRetrying':
      return t(
        'components.native-chat.status.temporaryErrorWithHttpStatusRetrying',
        'Temporary error · retrying (HTTP {{httpStatus}})',
        params
      )
  }
}

/** Keep the clock in the turn bar; this tail shows activity or discloses open reasoning. */
export function NativeChatTurnActivityLine({
  line,
  mark,
  quiet = false,
  context
}: {
  line: NativeChatLiveLine
  /** Where a transcript's dots stand; a line drawn alone spins by itself. */
  mark?: ReactNode
  /** Its words are already on screen elsewhere: the line keeps its place and only its mark shows. */
  quiet?: boolean
  /** The transcript's, so reasoning held while the window was hidden is drawn at once too. */
  context?: Pick<NativeChatTranscriptRowContext, 'heldTextSession' | 'savesAsRepliesGrow'>
}): React.JSX.Element {
  const t = useTranslate()
  const resolved = describeNativeChatActiveTurnLabel(line)
  const retryAt = resolved.source === 'retry' ? resolved.retry.retryAt : undefined
  const remainingSeconds = useRetryCountdownSeconds(retryAt)
  const retryTooltip = resolved.source === 'retry' ? resolved.retry.rawMessage : undefined
  const label =
    resolved.source === 'retry'
      ? retryStatusLabel(resolved.retry, remainingSeconds, t)
      : resolved.source === 'activity'
        ? resolved.text
        : resolved.source === 'waiting'
          ? resolved.delivering
            ? t('components.native-chat.status.sendingTo', 'Sending to {{agent}}…', {
                agent: resolved.agentName
              })
            : t('components.native-chat.status.waitingFor', 'Waiting for {{agent}}…', {
                agent: resolved.agentName
              })
          : resolved.source === 'compacting'
            ? t('components.native-chat.status.compacting', 'Compacting context…')
            : statusLabel(resolved.key, t)
  const { reasoning } = line
  // The finished row reads this key too, so a block opened here lands open once it ends.
  const disclosureKey = reasoning
    ? nativeChatReasoningDisclosureKey(reasoning.message.id)
    : undefined
  const disclosure = useNativeChatDisclosure(disclosureKey, false)
  const open = reasoning !== null && disclosure.open
  const labelId = useId()
  const isRetry = resolved.source === 'retry'
  const { rowRef, layerRef, onLightPass } = useNativeChatFlowWave<HTMLDivElement>({
    live: !quiet && resolved.source !== 'compacting',
    said: label,
    kind: isRetry ? 'retry' : undefined,
    isStatus: true
  })
  // The body unmounts when collapsed; this line outlives it, so its reveal resumes on reopening.
  const heldReveals = useNativeChatHeldReveals(disclosureKey)

  if (resolved.source === 'compacting') {
    return (
      <div aria-live="polite" aria-atomic="true" data-native-chat-turn-activity="true">
        <NativeChatCompactionRow state="running" label={label} />
      </div>
    )
  }
  const shownWords = (
    <span
      data-flow-words="words"
      className={cn('min-w-0 truncate text-chat-foreground', isRetry && 'tabular-nums')}
    >
      <span id={labelId}>{quiet ? null : label}</span>
    </span>
  )
  return (
    <Collapsible open={open} onOpenChange={disclosure.setOpen}>
      {/* Keep one live region so label changes announce; overlay its trigger and place reasoning outside it. */}
      <div
        ref={rowRef}
        onAnimationIteration={onLightPass}
        data-flow-step=""
        data-flow-light={quiet || isRetry ? undefined : 'on'}
        data-native-chat-turn-activity={quiet ? undefined : 'true'}
        data-state={open ? 'open' : 'closed'}
        aria-hidden={quiet || undefined}
        aria-live={quiet ? undefined : 'polite'}
        aria-atomic="true"
      >
        <span data-flow-step-mark="">{mark ?? <LoadingSpinner className="size-4" />}</span>
        {retryTooltip && !quiet ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <span
                tabIndex={0}
                className="inline-flex min-w-0 max-w-full items-center rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {shownWords}
              </span>
            </TooltipTrigger>
            <TooltipContent side="right" sideOffset={8} className="max-w-sm break-words">
              {retryTooltip}
            </TooltipContent>
          </Tooltip>
        ) : (
          shownWords
        )}
        <NativeChatFlowWaveLayer layerRef={layerRef} />
        {reasoning ? (
          <>
            <NativeChatReasoningChevron />
            <CollapsibleTrigger asChild>
              <button
                type="button"
                data-flow-disclosure=""
                aria-labelledby={labelId}
                className="absolute inset-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              />
            </CollapsibleTrigger>
          </>
        ) : null}
      </div>
      {reasoning ? (
        // Keyed, so the next thought never plays the last one's closing.
        <CollapsibleContent key={disclosureKey} animation="height">
          <NativeChatReplyRevealsContext.Provider value={heldReveals}>
            <NativeChatHeldTextSessionContext.Provider value={context?.heldTextSession}>
              <NativeChatSaveFallbackContext.Provider value={context?.savesAsRepliesGrow ?? false}>
                <NativeChatReasoningBody
                  rowKey={disclosureKey}
                  markdown={reasoning.markdown}
                  streaming
                  savedRevision={reasoning.message.journalRevision}
                />
              </NativeChatSaveFallbackContext.Provider>
            </NativeChatHeldTextSessionContext.Provider>
          </NativeChatReplyRevealsContext.Provider>
        </CollapsibleContent>
      ) : null}
    </Collapsible>
  )
}
