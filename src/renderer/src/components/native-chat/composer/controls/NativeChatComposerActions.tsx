import { NativeChatComposerDraftNotSavedIcon } from '../../drafts/NativeChatComposerDraftNotSavedIcon'
import { NativeChatRoomContext } from '../../native-chat-room-context'
import { memo, useContext, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { useUiLanguageRevision } from '@/i18n/use-ui-language-revision'
import type { NativeChatFollowUpBehavior } from '../../../../../../shared/native-chat/input/composer/native-chat-follow-up-behavior'
import type {
  SessionOptionDescriptor,
  SessionOptionsSurface
} from '../../../../../../shared/native-chat/input/native-chat-session-options'
import { NativeChatComposerPlanChip, useNativeChatPlanMode } from './NativeChatComposerPlanChip'
import {
  NativeChatComposerToolbar,
  type NativeChatComposerControl
} from './NativeChatComposerToolbar'
import { NativeChatSessionOptionPickers } from '../../session/options/controls/NativeChatSessionOptionPickers'
import type { NativeChatHarnessSwitchControl } from '../../session/options/structured/use-native-chat-harness-switch'
import { NativeChatComposerPermissionPicker } from '../../session/options/controls/NativeChatPermissionModePicker'
import { NativeChatComposerGoalChip } from './NativeChatComposerGoalChip'
import {
  NativeChatComposerInlineTrailing,
  useComposerPrimaryControl
} from './NativeChatComposerPrimaryControl'
import { NativeChatAttachButton } from './NativeChatAttachButton'
import { NativeChatDictationButton } from './NativeChatDictationButton'
import { NativeChatComposerMergedFooterContext } from './NativeChatComposerMergedWorkspace'
import { NativeChatContextUsageRing } from '../../usage/NativeChatContextUsageRing'
import type { NativeChatContextUsageSummary } from '../../../../../../shared/native-chat/native-chat-context-usage-summary'
import type { NativeChatOptionPickerRequest } from '../../session/options/controls/native-chat-option-picker-request'
import type { NativeChatSteerChordPreview } from '../../../../../../shared/native-chat/input/composer/use-native-chat-steer-chord-preview'

export function NativeChatComposerSingleRowInline({
  editor,
  actionsProps
}: {
  editor: ReactNode
  actionsProps: NativeChatComposerActionsProps
}): React.JSX.Element {
  return (
    <div data-custom-composer-row="" className="flex items-end gap-1">
      <div
        data-custom-composer-leading=""
        className="inline-flex shrink-0 items-center text-chat-foreground-faint"
      >
        <NativeChatAttachButton
          disabled={actionsProps.attachDisabled}
          onAttach={actionsProps.onAttach}
        />
      </div>
      {editor}
      <div
        data-custom-composer-trailing=""
        className="inline-flex shrink-0 items-center gap-0.5 text-chat-foreground-faint"
      >
        <NativeChatComposerInlineTrailing {...actionsProps} />
      </div>
    </div>
  )
}

export function NativeChatComposerMergedFooter({
  actionsProps,
  workspaceFooter
}: {
  actionsProps: NativeChatComposerActionsProps
  workspaceFooter?: ReactNode
}): React.JSX.Element {
  return (
    <div
      data-custom-composer-footer-wrap=""
      className="mt-[5px] px-2 [&:not(:has([data-composer-control]>*,[data-composer-middle]>*))]:hidden"
    >
      <NativeChatComposerMergedFooterContext.Provider value={true}>
        <NativeChatComposerActions
          {...actionsProps}
          mergedFooter
          workspaceFooter={workspaceFooter}
        />
      </NativeChatComposerMergedFooterContext.Provider>
    </div>
  )
}

export type NativeChatComposerActionsProps = {
  glass?: boolean
  editSession?: { cancel: () => void; saveBlockedReason?: string }
  attachDisabled: boolean
  dictationDisabled: boolean
  sendDisabled: boolean
  /** The id of the line saying why Save is disabled, which the message box also points to. */
  saveReasonId?: string
  /** Shown on the disabled send button: what the user can do to send. */
  sendBlockedReason?: string | null
  /** Send was taken and is still going out: the button shows it working. */
  sendPending?: boolean
  /** Storage refused this draft; it is held in memory only. */
  draftNotSaved?: boolean
  isWorking: boolean
  /** The draft holds text or images: while the agent works, Send takes Stop's place. */
  hasDraft?: boolean
  /** While the agent works: what Cmd/Ctrl+Enter would do instead of a plain send, when it differs. */
  alternateSend?: NativeChatFollowUpBehavior
  /** This client's Stop request is in flight: the Stop control is disabled and says so. */
  isStopping?: boolean
  isDictating: boolean
  isDictationHoldMode: boolean
  onAttach: () => void
  onDictationToggle: () => void
  onDictationHoldStart: () => void
  onDictationHoldEnd: () => void
  onSend: () => void
  /** Cmd/Ctrl is held: Send names, and a click runs, what Cmd/Ctrl+Enter would do. */
  steerPreview?: NativeChatSteerChordPreview | null
  /** Sending into the running turn cancels it first: mid-turn steer previews read Interrupt & send. */
  steerInterrupts?: boolean
  onSteerPreview?: () => void
  onStop?: () => void
  sessionOptionsSurface: SessionOptionsSurface | null
  sessionOptionsSnapshot: SessionOptionDescriptor[]
  sessionOptionsPickerRequest?: NativeChatOptionPickerRequest | null
  harnessSwitch?: NativeChatHarnessSwitchControl | null
  focusComposer?: () => void
  /** Present while the composer is in goal mode; the chip calls it to leave. */
  onExitGoalMode?: () => void
  /** Absent until the session has reported or the transcript can estimate. */
  contextUsage?: NativeChatContextUsageSummary | null
  /** The chat's agent, whose permission modes the picker describes. */
  agent?: string
  /** A launch prompt: Attach and dictation are its only controls; launching is the panel's. */
  launchPrompt?: boolean
  /** Custom desktop docked single-row footer: Attach, dictation and primary live inside the card. */
  mergedFooter?: boolean
  /** Workspace details slot rendered in the merged single-row footer's middle zone. */
  workspaceFooter?: ReactNode
}

// Memoized: typing re-renders the composer per keystroke, and these controls rarely change with it.
export const NativeChatComposerActions = memo(function NativeChatComposerActions({
  editSession,
  attachDisabled,
  dictationDisabled,
  sendDisabled,
  saveReasonId,
  sendBlockedReason,
  sendPending = false,
  draftNotSaved,
  isWorking,
  hasDraft = false,
  alternateSend,
  isStopping = false,
  isDictating,
  isDictationHoldMode,
  onAttach,
  onDictationToggle,
  onDictationHoldStart,
  onDictationHoldEnd,
  onSend,
  steerPreview = null,
  steerInterrupts = false,
  onSteerPreview,
  onStop,
  sessionOptionsSurface,
  sessionOptionsSnapshot,
  sessionOptionsPickerRequest,
  harnessSwitch,
  onExitGoalMode,
  contextUsage,
  focusComposer,
  agent,
  launchPrompt = false,
  glass = false,
  mergedFooter = false,
  workspaceFooter
}: NativeChatComposerActionsProps): React.JSX.Element {
  const t = useTranslate()
  useUiLanguageRevision()
  const roomReplies = useContext(NativeChatRoomContext)?.replies
  const mode = useNativeChatPlanMode({
    surface: sessionOptionsSurface,
    snapshot: sessionOptionsSnapshot,
    focusComposer
  })
  const { saveReason, primary } = useComposerPrimaryControl({
    editSession,
    sendDisabled,
    saveReasonId,
    sendBlockedReason,
    sendPending,
    isWorking,
    hasDraft,
    alternateSend,
    isStopping,
    onSend,
    steerPreview,
    steerInterrupts,
    onSteerPreview,
    onStop,
    focusComposer
  })

  const attach = <NativeChatAttachButton disabled={attachDisabled} onAttach={onAttach} />
  const dictation = (
    <NativeChatDictationButton
      disabled={dictationDisabled}
      isDictating={isDictating}
      isHoldMode={isDictationHoldMode}
      onToggle={onDictationToggle}
      onHoldStart={onDictationHoldStart}
      onHoldEnd={onDictationHoldEnd}
    />
  )
  if (launchPrompt) {
    return (
      <div className="flex items-center text-muted-foreground">
        {attach}
        {dictation}
      </div>
    )
  }

  const model: NativeChatComposerControl = {
    id: 'model',
    content: (
      <NativeChatSessionOptionPickers
        glass={glass}
        agent={agent}
        surface={sessionOptionsSurface}
        snapshot={sessionOptionsSnapshot}
        isWorking={isWorking}
        pickerRequest={sessionOptionsPickerRequest}
        harnessSwitch={harnessSwitch}
        focusComposer={focusComposer}
      />
    )
  }
  const modelLeads = glass
  const left: NativeChatComposerControl[] = [
    ...(mergedFooter ? [] : [{ id: 'attach', priority: 6, content: attach }]),
    ...(modelLeads ? [model] : []),
    ...(roomReplies ? [{ id: 'room-replies', priority: 6, content: roomReplies }] : []),
    {
      id: 'permissions',
      priority: 5,
      content: (
        <NativeChatComposerPermissionPicker
          surface={sessionOptionsSurface}
          snapshot={sessionOptionsSnapshot}
          {...(agent ? { agent } : {})}
          switchAgent={harnessSwitch?.pendingSwitch?.agent}
          appearance={mergedFooter && !glass ? 'compact' : 'icon'}
        />
      )
    },
    ...(mode
      ? [
          {
            id: 'plan',
            priority: 4,
            content: <NativeChatComposerPlanChip control={mode} />,
            overflow: (close: () => void) => (
              <NativeChatComposerPlanChip control={mode} onExit={close} />
            )
          }
        ]
      : []),
    ...(onExitGoalMode
      ? [
          {
            id: 'goal',
            priority: 4,
            // The focused chip unmounts on exit, so put the caret back in the box, as Plan does.
            content: (
              <NativeChatComposerGoalChip
                onExit={() => {
                  onExitGoalMode()
                  focusComposer?.()
                }}
              />
            ),
            overflow: (close: () => void) => (
              <NativeChatComposerGoalChip
                onExit={() => {
                  onExitGoalMode()
                  focusComposer?.()
                  close()
                }}
              />
            )
          }
        ]
      : [])
  ]
  const right: NativeChatComposerControl[] = [
    ...(modelLeads ? [] : [model]),
    ...(contextUsage
      ? [
          {
            id: 'context',
            priority: 0,
            content: <NativeChatContextUsageRing usage={contextUsage} />
          }
        ]
      : []),
    ...(mergedFooter ? [] : [{ id: 'dictation', priority: 2, content: dictation }]),
    ...(draftNotSaved
      ? [{ id: 'draft', priority: 1, content: <NativeChatComposerDraftNotSavedIcon shown /> }]
      : []),
    ...(editSession
      ? [
          {
            id: 'cancel',
            priority: 3,
            content: (
              <Button type="button" variant="ghost" size="sm" onClick={editSession.cancel}>
                {t('common.cancel', 'Cancel')}
              </Button>
            )
          }
        ]
      : [])
  ]
  const toolbar = (
    <NativeChatComposerToolbar
      left={left}
      middle={mergedFooter ? workspaceFooter : undefined}
      focusComposer={focusComposer}
      right={right}
      primary={mergedFooter ? undefined : primary}
      mergedFooter={mergedFooter}
    />
  )
  if (!saveReason) {
    return toolbar
  }
  // Its own line above the toolbar, ending at Save, so narrow columns never push Cancel aside.
  return (
    <>
      <p id={saveReasonId} className="w-full text-right text-xs text-muted-foreground">
        {saveReason}
      </p>
      {toolbar}
    </>
  )
})
