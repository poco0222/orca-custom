import { memo, type ReactNode } from 'react'
import { ArrowUp, CircleStop, CornerDownRight, ListEnd, Loader2, Save, Square } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { getScreenSubmitShortcutLabel } from '@/lib/keyboard/screen-submit-shortcut'
import { useUiLanguageRevision } from '@/i18n/use-ui-language-revision'
import type { NativeChatFollowUpBehavior } from '../../../../../../shared/native-chat/input/composer/native-chat-follow-up-behavior'
import type { NativeChatSteerChordPreview } from '../../../../../../shared/native-chat/input/composer/use-native-chat-steer-chord-preview'
import { NativeChatComposerPrimaryButton } from './NativeChatComposerPrimaryButton'
import { NativeChatDictationButton } from './NativeChatDictationButton'

export type ComposerPrimaryControlProps = {
  editSession?: { cancel: () => void; saveBlockedReason?: string }
  sendDisabled: boolean
  saveReasonId?: string
  sendBlockedReason?: string | null
  sendPending?: boolean
  isWorking: boolean
  hasDraft?: boolean
  alternateSend?: NativeChatFollowUpBehavior
  isStopping?: boolean
  onSend: () => void
  steerPreview?: NativeChatSteerChordPreview | null
  steerInterrupts?: boolean
  onSteerPreview?: () => void
  onStop?: () => void
  focusComposer?: () => void
}

export type NativeChatComposerInlineTrailingProps = Omit<
  ComposerPrimaryControlProps,
  'editSession' | 'saveReasonId'
> & {
  dictationDisabled: boolean
  isDictating: boolean
  isDictationHoldMode: boolean
  onDictationToggle: () => void
  onDictationHoldStart: () => void
  onDictationHoldEnd: () => void
}

export function useComposerPrimaryControl({
  editSession,
  sendDisabled,
  saveReasonId,
  sendBlockedReason,
  sendPending = false,
  isWorking,
  hasDraft = false,
  alternateSend,
  isStopping = false,
  onSend,
  steerPreview = null,
  steerInterrupts = false,
  onSteerPreview,
  onStop,
  focusComposer
}: ComposerPrimaryControlProps): { saveReason: string | undefined; primary: ReactNode } {
  const t = useTranslate()
  useUiLanguageRevision()
  const saveReason =
    editSession && sendDisabled && saveReasonId ? editSession.saveBlockedReason : undefined
  // Like Enter, a typed draft sends while the agent works; Esc still stops.
  const stops = isWorking && !hasDraft
  const handleCriticalAction = (event: React.MouseEvent<HTMLButtonElement>): void => {
    // Ignore a double-click’s second press after Send becomes Stop so it cannot cancel the newly started turn.
    if (event.detail > 1) {
      return
    }
    if (stops) {
      onStop?.()
    } else {
      onSend()
    }
  }
  const sendReason = stops ? null : (sendBlockedReason ?? null)
  const sendHint =
    sendReason ??
    (!stops && alternateSend
      ? alternateSend === 'steer'
        ? steerInterrupts
          ? t(
              'components.native-chat.composer.alternateInterruptHint',
              '{{shortcut}} to interrupt & send',
              { shortcut: getScreenSubmitShortcutLabel() }
            )
          : t('components.native-chat.composer.alternateSteerHint', '{{shortcut}} to steer', {
              shortcut: getScreenSubmitShortcutLabel()
            })
        : t('components.native-chat.composer.alternateQueueHint', '{{shortcut}} to queue', {
            shortcut: getScreenSubmitShortcutLabel()
          })
      : null)
  const interruptsPreview =
    steerInterrupts && isWorking && (steerPreview === 'steer' || steerPreview === 'steer-queued')
  const steerPreviewLabel =
    steerPreview === 'queue'
      ? t('components.native-chat.composer.previewQueue', 'Queue')
      : interruptsPreview
        ? t('components.native-chat.queuedMessages.interrupt', 'Interrupt & send')
        : steerPreview === 'steer'
          ? t('components.native-chat.composer.previewSteer', 'Steer')
          : t('components.native-chat.composer.previewSteerQueued', 'Steer queued')

  const sendButton = editSession ? (
    <Button
      type="button"
      variant="composer-primary"
      size="sm"
      aria-label={t('components.native-chat.queuedMessages.save', 'Save')}
      aria-describedby={saveReason ? saveReasonId : undefined}
      className="group-data-[terminal=true]/toolbar:size-8 pointer-coarse:group-data-[terminal=true]/toolbar:size-10"
      disabled={sendDisabled}
      onMouseDown={(event) => event.preventDefault()}
      onClick={handleCriticalAction}
    >
      <span data-composer-primary-label>
        {t('components.native-chat.queuedMessages.save', 'Save')}
      </span>
      <span data-composer-primary-icon aria-hidden="true" className="hidden">
        <Save className="size-4" />
      </span>
    </Button>
  ) : (
    <NativeChatComposerPrimaryButton
      data-native-chat-critical-action={stops ? 'stop' : undefined}
      focusComposer={focusComposer}
      aria-label={
        stops
          ? isStopping
            ? t('components.native-chat.status.stopping', 'Stopping…')
            : t('components.native-chat.stop', 'Stop the agent')
          : (sendReason ?? t('components.native-chat.composer.send', 'Send'))
      }
      disabled={sendDisabled || (stops && isStopping)}
      onClick={handleCriticalAction}
      variant={stops ? 'composer-secondary' : 'composer-primary'}
    >
      {stops ? (
        <Square className="size-3.5 fill-current" />
      ) : sendPending ? (
        <Loader2 className="size-4 animate-spin" />
      ) : (
        <ArrowUp className="size-4" />
      )}
    </NativeChatComposerPrimaryButton>
  )

  const primary =
    steerPreview && !editSession && (steerPreview === 'steer-queued' || !sendDisabled) ? (
      <NativeChatComposerPrimaryButton
        data-native-chat-steer-preview={steerPreview}
        aria-label={steerPreviewLabel}
        onClick={(event) => {
          // As Send: the action can change between a double-click's presses (Steer, then Steer queued).
          if (event.detail <= 1) {
            onSteerPreview?.()
          }
        }}
      >
        {steerPreview === 'queue' ? (
          <ListEnd className="size-4" />
        ) : interruptsPreview ? (
          <CircleStop className="size-4" />
        ) : (
          <CornerDownRight className="size-4" />
        )}
      </NativeChatComposerPrimaryButton>
    ) : sendHint ? (
      <Tooltip>
        <TooltipTrigger asChild>
          {/* A disabled button gets no pointer events, so the wrapper carries the hover. */}
          <span className="inline-flex">{sendButton}</span>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={4}>
          {sendHint}
        </TooltipContent>
      </Tooltip>
    ) : (
      sendButton
    )
  return { saveReason, primary }
}

export function composerPromptEditorClassName({
  launch,
  editSession,
  singleRow,
  hasAttachments,
  showsIdleHint,
  hasSuggestion
}: {
  launch: boolean
  editSession: boolean
  singleRow: boolean
  hasAttachments: boolean
  showsIdleHint: boolean
  hasSuggestion: boolean
}): string {
  const heightCap = editSession
    ? 'max-h-[calc(8lh+0.5rem)]'
    : hasAttachments
      ? 'max-h-[min(clamp(calc(8lh+0.5rem),calc(50cqh-var(--spacing)*25),calc(20lh+0.5rem)),max(3rem,calc(60cqh-var(--spacing)*42.5)))]'
      : 'max-h-[min(clamp(calc(8lh+0.5rem),calc(50cqh-var(--spacing)*25),calc(20lh+0.5rem)),max(3rem,calc(60cqh-var(--spacing)*25)))]'
  const minHeight = editSession
    ? 'min-h-7 pointer-coarse:min-h-11'
    : singleRow
      ? 'min-h-8 pointer-coarse:min-h-11'
      : 'min-h-12 pointer-coarse:min-h-14'
  return [
    'w-full bg-transparent text-sm outline-none overflow-y-auto scrollbar-sleek',
    singleRow ? 'px-1.5 py-1.5' : 'px-2 py-1',
    launch
      ? 'min-h-7 max-h-[calc(6lh+0.5rem)] text-foreground placeholder:text-muted-foreground [&_p.is-editor-empty:only-child]:before:!h-auto [&_p.is-editor-empty:only-child]:before:w-full [&_p.is-editor-empty:only-child]:before:mr-[-100%]'
      : `${heightCap} text-chat-foreground-strong placeholder:text-chat-foreground-faint [[data-native-chat-dock-fit~=composer]_[data-native-chat-dock]:has([data-native-chat-question-card])_&]:max-h-[calc(3lh+0.5rem)] ${minHeight}`,
    singleRow && !hasSuggestion
      ? '[&_p.is-editor-empty:only-child]:before:!h-auto [&_p.is-editor-empty:only-child]:before:w-full [&_p.is-editor-empty:only-child]:before:mr-[-100%] [&_p.is-editor-empty:only-child]:before:truncate'
      : '',
    !launch && !editSession && hasAttachments
      ? '[[data-native-chat-dock-fit~=composer]_[data-native-chat-dock]:not(:has([data-native-chat-question-card]))_&]:max-h-[max(4.5rem,calc(3lh+0.5rem))]'
      : '',
    showsIdleHint ? '[&_p.is-editor-empty:only-child]:before:!text-chat-hint' : '',
    '[&[contenteditable=false]]:cursor-not-allowed [&[contenteditable=false]]:opacity-50'
  ]
    .filter(Boolean)
    .join(' ')
}

/** Trailing in-card controls (dictation + primary Send/Stop/Steer) for the custom single-row composer. */
export const NativeChatComposerInlineTrailing = memo(function NativeChatComposerInlineTrailing({
  dictationDisabled,
  isDictating,
  isDictationHoldMode,
  onDictationToggle,
  onDictationHoldStart,
  onDictationHoldEnd,
  ...primaryProps
}: NativeChatComposerInlineTrailingProps): React.JSX.Element {
  const { primary } = useComposerPrimaryControl(primaryProps)
  return (
    <>
      <NativeChatDictationButton
        disabled={dictationDisabled}
        isDictating={isDictating}
        isHoldMode={isDictationHoldMode}
        onToggle={onDictationToggle}
        onHoldStart={onDictationHoldStart}
        onHoldEnd={onDictationHoldEnd}
      />
      {primary}
    </>
  )
})
