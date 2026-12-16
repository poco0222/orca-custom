import { NativeChatPromptEditor } from './NativeChatPromptEditor'
import { notifyNativeChatComposerState } from '../focus/native-chat-composer-mount'
import type { NativeChatComposerInput } from './native-chat-composer-input'
import { useCallback, useId, useLayoutEffect, useMemo, useRef } from 'react'
import { flushSync } from 'react-dom'
import { glassComposer, followCardLight } from '../controls/native-chat-glass'
import { cn } from '@/lib/class-names'
import { NativeChatComposerMenus } from '../pickers/NativeChatComposerMenus'
import {
  NativeChatComposerActions,
  NativeChatComposerMergedFooter,
  NativeChatComposerSingleRowInline
} from '../controls/NativeChatComposerActions'
import { composerPromptEditorClassName } from '../controls/NativeChatComposerPrimaryControl'
import { NativeChatComposerNotices } from '../controls/NativeChatComposerNotices'
import { NativeChatReplyStrip } from '../reply/NativeChatReplyStrip'
import { NativeChatImageAttachmentPreview } from '../../attachments/chips/NativeChatImageAttachmentPreview'

import { useNativeChatComposerDraftUnsaved } from '../../drafts/use-native-chat-draft-unsaved'
import { useNativeChatComposerGlow } from '../../native-chat-composer-glow'
import { nativeChatComposerPlaceholder } from '../controls/native-chat-composer-placeholder'
import { useTranslate } from '@/i18n/use-translate'
import { useLatestHandler } from '@/lib/use-latest-handler'
import type { NativeChatComposerFieldProps } from '../../native-chat-composer-field-props'
import { imeComposedSegment } from '@/lib/text-input/ime/ime-composed-segment'
import {
  acceptNativeChatPromptSuggestion,
  insertNativeChatPromptSuggestion
} from './native-chat-prompt-suggestion-accept'
import { NativeChatPromptSuggestionBadge } from './NativeChatPromptSuggestionBadge'
import { useNativeChatDockJoinedCard } from '../../pane/dock/native-chat-dock-joined-card'

function noop(): void {}

export type { NativeChatComposerFieldProps } from '../../native-chat-composer-field-props'

export function NativeChatComposerField(props: NativeChatComposerFieldProps): React.JSX.Element {
  const {
    editSession,
    draftScopeKey,
    positionTarget,
    textareaRef,
    draft,
    disabled,
    hasPty,
    canSend,
    placeholderHint,
    idleHint,
    promptSuggestion,
    autocomplete,
    mentionFiles,
    activeSuggestion,
    notices,
    imageAttachments,
    numberImages = false,
    attachmentEnvironmentId,
    sendButtonDisabled,
    imeEnterGesture,
    onDraftChange,
    onTextareaSelect,
    onKeyDown,
    onImeSettled,
    onPaste,
    pickerListboxId,
    onChoosePickerItem,
    onRetrySkills,
    onChooseMentionFile,
    onHoverMentionOption,
    onRemoveImageAttachment,
    onAttach,
    onDictationToggle,
    onDictationHoldStart,
    onDictationHoldEnd,
    onSend,
    onSteerPreview,
    onStop,
    goalMode,
    agent,
    launchPrompt,
    workspaceFooter,
    sideChat,
    singleRowLayout
  } = props
  const t = useTranslate()
  // Save is disabled and so never focused: the box names why too, so Enter doing nothing is explained.
  const saveReasonId = useId()
  const saveReason = editSession && sendButtonDisabled ? editSession.saveBlockedReason : undefined
  const draftNotSaved = useNativeChatComposerDraftUnsaved(draftScopeKey)
  const glowing = useNativeChatComposerGlow(draftScopeKey)
  const optionCount =
    autocomplete.mode === 'slash'
      ? autocomplete.items.length
      : autocomplete.mode === 'mention'
        ? mentionFiles.files.length
        : 0
  // Value the IME started from, and whether a programmatic clear was dropped on top of it.
  const compositionBaseRef = useRef('')
  const imageRow = useMemo(() => imageAttachments.map(({ id }) => id), [imageAttachments])
  const droppedDraftClearRef = useRef(false)
  // Remember the editor’s last draft because chip node views can flushSync a render before its onChange publishes.
  const editorDraftRef = useRef<string | null>(null)

  const settleImeValue = (element: NativeChatComposerInput): void => {
    if (droppedDraftClearRef.current) {
      droppedDraftClearRef.current = false
      element.value = imeComposedSegment(compositionBaseRef.current, element.value)
    }
    onImeSettled(element)
  }

  // Why: stable identities let the memoized editor and actions skip the per-keystroke render (#35836).
  const editorChange = useLatestHandler((input: NativeChatComposerInput) => {
    const value = input.value
    editorDraftRef.current = value
    onDraftChange(value, input)
  })
  const editorSelect = useLatestHandler(onTextareaSelect)
  // An open picker takes Tab first; another mode's hint outranks the suggestion.
  const suggestion = autocomplete.mode === 'none' ? promptSuggestion : undefined
  const placeholderSuggestion =
    !launchPrompt && !editSession && !goalMode?.active && placeholderHint == null && !disabled
      ? suggestion
      : undefined
  // A disabled box already dims to half, so its hint keeps the faint tone.
  const showsIdleHint =
    idleHint != null &&
    !disabled &&
    !launchPrompt &&
    !editSession &&
    !goalMode?.active &&
    placeholderHint == null &&
    suggestion == null
  const editorKeyDownCapture = useLatestHandler((event: React.KeyboardEvent<HTMLDivElement>) => {
    if (
      !imeEnterGesture.ownsKeyDown(event) &&
      !acceptNativeChatPromptSuggestion(
        event,
        placeholderSuggestion,
        textareaRef.current,
        imeEnterGesture.isComposing
      )
    ) {
      onKeyDown(event)
    }
  })
  const acceptSuggestion = useLatestHandler(() => {
    insertNativeChatPromptSuggestion(
      placeholderSuggestion,
      textareaRef.current,
      imeEnterGesture.isComposing
    )
  })
  const editorBlur = useLatestHandler(() => {
    const compositionWasActive = imeEnterGesture.isComposing()
    imeEnterGesture.reset()
    if (compositionWasActive) {
      settleImeValue(textareaRef.current!)
    }
    notifyNativeChatComposerState()
  })
  const editorCompositionStart = useLatestHandler(() => {
    if (imeEnterGesture.isComposing()) {
      imeEnterGesture.setComposing(false)
      // Settle the interrupted composition before the new one takes browser ownership.
      flushSync(() => settleImeValue(textareaRef.current!))
    }
    compositionBaseRef.current = textareaRef.current!.value
    imeEnterGesture.setComposing(true)
  })
  const editorCompositionEnd = useLatestHandler(() => {
    const compositionWasActive = imeEnterGesture.isComposing()
    imeEnterGesture.setComposing(false)
    if (compositionWasActive) {
      settleImeValue(textareaRef.current!)
    }
    notifyNativeChatComposerState()
  })
  const editorPaste = useLatestHandler(onPaste)
  const attach = useLatestHandler(onAttach)
  const dictationToggle = useLatestHandler(onDictationToggle)
  const dictationHoldStart = useLatestHandler(onDictationHoldStart)
  const dictationHoldEnd = useLatestHandler(onDictationHoldEnd)
  const send = useLatestHandler(onSend)
  const runSteerPreview = useLatestHandler(onSteerPreview ?? noop)
  const stop = useLatestHandler(onStop ?? noop)
  const exitGoalMode = useLatestHandler(goalMode?.exit ?? noop)

  // Browser owns the provisional value; React synchronizes drafts only between IME sessions.
  useLayoutEffect(() => {
    const textarea = textareaRef.current
    if (!textarea) {
      return
    }
    if (imeEnterGesture.isComposing()) {
      // Remember async send clears during composition so sent text cannot leak into the next message; other drafts still yield to IME.
      droppedDraftClearRef.current =
        droppedDraftClearRef.current || (draft === '' && textarea.value !== '')
      return
    }
    droppedDraftClearRef.current = false
    if (draft !== editorDraftRef.current && textarea.value !== draft) {
      textarea.value = draft
    }
    editorDraftRef.current = draft
  }, [draft, imeEnterGesture, textareaRef])

  // Stable so the memoized option pickers keep their identity.
  const focusComposer = useCallback(() => textareaRef.current?.focus(), [textareaRef])
  // A launch prompt sits in a popover, so it takes the app's surface instead of the chat's.
  const launch = launchPrompt !== undefined
  // A queued-message edit sits inside its queue row, so it skips the dock's strip, gutter and column.
  const docked = !launch && !editSession
  const singleRow = docked && singleRowLayout === true
  const glass = docked && !singleRow && glassComposer()
  const card = useRef<HTMLDivElement>(null)
  const joined = useNativeChatDockJoinedCard('composer')
  const joinedCard = docked ? joined : null

  const promptEditor = (
    <div className={cn('group/suggestion relative', singleRow && 'min-w-0 flex-1')}>
      <NativeChatPromptEditor
        scopeKey={draftScopeKey}
        positionTarget={positionTarget}
        imageRow={imageRow}
        inputRef={textareaRef}
        isComposing={imeEnterGesture.isComposing}
        initialValue={draft}
        disabled={disabled}
        sideChat={sideChat}
        onChange={editorChange}
        onKeyDownCapture={editorKeyDownCapture}
        onBlur={editorBlur}
        onCompositionStart={editorCompositionStart}
        onCompositionEnd={editorCompositionEnd}
        onPasteCapture={editorPaste}
        onSelect={editorSelect}
        aria-expanded={autocomplete.mode !== 'none'}
        aria-controls={autocomplete.mode !== 'none' ? pickerListboxId : undefined}
        aria-describedby={saveReason ? saveReasonId : undefined}
        aria-activedescendant={
          optionCount > 0
            ? `${pickerListboxId}-option-${Math.min(activeSuggestion, optionCount - 1)}`
            : undefined
        }
        placeholder={
          launchPrompt
            ? launchPrompt.placeholder
            : editSession
              ? t('components.native-chat.queuedMessages.editMessage', 'Edit message')
              : goalMode?.active
                ? t(
                    'components.native-chat.goal.placeholder',
                    'Describe your goal, define measurable outcomes for best results'
                  )
                : (placeholderHint ??
                  suggestion ??
                  idleHint ??
                  nativeChatComposerPlaceholder(hasPty, canSend, props.afterStop, t))
        }
        // Let layout handle wrapping and touch targets without JS measurement; single-row uses a 32px desktop floor (~48px card).
        className={composerPromptEditorClassName({
          launch,
          editSession: Boolean(editSession),
          singleRow,
          hasAttachments: imageAttachments.length > 0,
          showsIdleHint,
          hasSuggestion: Boolean(placeholderSuggestion)
        })}
      />
      {placeholderSuggestion ? (
        <NativeChatPromptSuggestionBadge
          suggestion={placeholderSuggestion}
          onAccept={acceptSuggestion}
          className={singleRow ? 'inset-x-1.5 inset-y-1.5' : undefined}
        />
      ) : null}
    </div>
  )

  const sharedActionsProps = {
    attachDisabled: props.attachDisabled,
    dictationDisabled: props.dictationDisabled,
    sendDisabled: sendButtonDisabled,
    saveReasonId,
    sendBlockedReason: props.sendBlockedReason,
    sendPending: props.sendPending ?? false,
    draftNotSaved,
    isWorking: props.isWorking,
    hasDraft: props.hasDraft ?? false,
    alternateSend: props.alternateSend,
    isStopping: props.isStopping ?? false,
    isDictating: props.isDictating,
    isDictationHoldMode: props.isDictationHoldMode,
    onAttach: attach,
    onDictationToggle: dictationToggle,
    onDictationHoldStart: dictationHoldStart,
    onDictationHoldEnd: dictationHoldEnd,
    onSend: send,
    steerPreview: props.steerPreview ?? null,
    steerInterrupts: props.steerInterrupts,
    onSteerPreview: runSteerPreview,
    onStop: onStop ? stop : undefined,
    sessionOptionsSurface: props.sessionOptionsSurface,
    sessionOptionsSnapshot: props.sessionOptionsSnapshot,
    contextUsage: props.contextUsage,
    sessionOptionsPickerRequest: props.sessionOptionsPickerRequest,
    harnessSwitch: props.harnessSwitch,
    focusComposer,
    onExitGoalMode: goalMode?.active ? exitGoalMode : undefined,
    ...(agent ? { agent } : {})
  }

  return (
    <div
      data-composer-field={launch ? undefined : glass ? 'glass' : ''}
      data-custom-composer-single-row={singleRow ? '' : undefined}
      className={cn(!launch && '@container/composer-field shrink-0', docked && 'bg-chat-pane')}
    >
      <div className={docked ? 'native-chat-composer-gutter pt-2 pb-4' : undefined}>
        <div
          className={cn('relative w-full', docked && 'mx-auto max-w-(--chat-content-max-width)')}
        >
          <NativeChatComposerMenus
            autocomplete={autocomplete}
            mention={mentionFiles}
            activeIndex={activeSuggestion}
            listboxId={pickerListboxId}
            onChooseItem={onChoosePickerItem}
            onRetrySkills={onRetrySkills}
            onChooseMention={onChooseMentionFile}
            onHoverMention={onHoverMentionOption}
          />
          <NativeChatComposerNotices
            notices={notices.map((notice) =>
              // A dismissed row takes its focused × with it; the message box gets focus back.
              notice.onDismiss
                ? {
                    ...notice,
                    onDismiss: () => {
                      notice.onDismiss?.()
                      textareaRef.current?.focus()
                    }
                  }
                : notice
            )}
            className="mb-1.5"
          />
          {joinedCard}
          <div
            ref={card}
            {...(glass ? followCardLight : undefined)}
            data-native-chat-dock-pinned={launch ? undefined : ''}
            data-custom-composer-card={singleRow ? '' : undefined}
            className={cn(
              // Use a constant container border so focus changes cannot flash it.
              'group/composer border shadow-xs',
              singleRow ? 'py-[7px] pr-1 pl-2' : 'p-1.5',
              // Inside the queue card, no rounder than the card around it.
              editSession ? 'rounded-lg' : 'rounded-xl',
              // A joined card above makes the two one shape.
              joinedCard !== null && 'rounded-t-none',
              !launch && 'native-chat-composer-card',
              launch
                ? 'border-foreground/10 bg-background dark:bg-foreground/[0.04]'
                : 'border-chat-composer-border bg-chat-composer-surface',
              // Contain caret-blink repaint to the composer; keep 4px slack around overhanging attachment buttons, while menus use portals.
              '[contain:paint]',
              glowing && 'native-chat-composer-glow'
            )}
          >
            <NativeChatReplyStrip scopeKey={draftScopeKey} agent={agent} onDone={focusComposer} />
            {imageAttachments.length > 0 ? (
              <div
                data-native-chat-composer-attachments=""
                className={cn('mb-2 flex flex-wrap gap-2 px-1', singleRow ? 'pt-0.5' : 'pt-1.5')}
              >
                {imageAttachments.map((attachment, index) => (
                  <NativeChatImageAttachmentPreview
                    key={attachment.id}
                    attachment={attachment}
                    hostEnvironmentId={attachmentEnvironmentId}
                    notesScopeKey={draftScopeKey}
                    number={numberImages ? index + 1 : undefined}
                    onRemove={onRemoveImageAttachment}
                  />
                ))}
              </div>
            ) : null}
            {singleRow ? (
              <NativeChatComposerSingleRowInline
                editor={promptEditor}
                actionsProps={sharedActionsProps}
              />
            ) : (
              <>
                {promptEditor}
                <div
                  className={cn(
                    'flex flex-wrap items-center gap-2 pt-0.5',
                    // An empty launch prompt is one line; its controls appear once it has focus, content or live dictation.
                    launch &&
                      !props.isDictating &&
                      draft === '' &&
                      imageAttachments.length === 0 &&
                      'hidden group-focus-within/composer:flex'
                  )}
                >
                  <NativeChatComposerActions
                    {...sharedActionsProps}
                    glass={glass}
                    editSession={editSession}
                    launchPrompt={launch}
                  />
                </div>
              </>
            )}
          </div>
          {singleRow ? (
            <NativeChatComposerMergedFooter
              actionsProps={sharedActionsProps}
              workspaceFooter={workspaceFooter}
            />
          ) : (
            workspaceFooter
          )}
        </div>
      </div>
    </div>
  )
}
