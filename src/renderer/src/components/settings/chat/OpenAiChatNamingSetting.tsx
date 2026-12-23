import { useEffect, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { toast } from 'sonner'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import { useTranslate } from '@/i18n/use-translate'
import { appStoreActions } from '@/store/actions'
import { Button } from '../../ui/button'
import { SettingsSwitchRow } from '../form-controls/SettingsFormControls'

type OpenAiChatNamingSettingProps = {
  settings: GlobalSettings
  updateSettings: (updates: Partial<GlobalSettings>) => void | Promise<void>
}

/** Local-only: names new native chats through the OpenAI API with the transcription key. */
export function OpenAiChatNamingSetting({
  settings,
  updateSettings
}: OpenAiChatNamingSettingProps): React.JSX.Element {
  const t = useTranslate()
  const keyConfigured = useOpenAiKeyConfigured(settings.voice?.openAiApiKeyConfigured === true)
  const enabledAt = settings.openAiChatNamingEnabledAt ?? 0
  const on = enabledAt > 0
  const paused = enabledAt === -1

  // Patch only this key so unsaved naming-recipe drafts and other settings stay untouched.
  const write = (value: number): void => {
    void Promise.resolve(updateSettings({ openAiChatNamingEnabledAt: value })).catch(() =>
      toast.error(t('settings.chat.names.saveFailed', 'Could not save chat name settings.'))
    )
  }

  const note = paused ? (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 pt-0.5 text-xs">
      <span className="flex min-w-0 items-start gap-1.5 text-foreground">
        <AlertTriangle className="mt-px size-3.5 shrink-0 text-status-warning" />
        {t(
          'settings.chat.names.openAiPaused',
          'Paused because your OpenAI API balance ran out. You can turn it back on once your balance is available again.'
        )}
      </span>
      <Button
        variant="outline"
        size="xs"
        disabled={!keyConfigured}
        onClick={() => write(Date.now())}
      >
        {t('settings.chat.names.openAiResume', 'Resume')}
      </Button>
    </div>
  ) : !keyConfigured ? (
    <div className="flex flex-wrap items-center gap-x-1 text-xs text-muted-foreground">
      <span>
        {t(
          'settings.chat.names.openAiKeyMissing',
          'Needs the OpenAI API key used for voice transcription.'
        )}
      </span>
      <Button
        variant="link"
        size="inlineText"
        onClick={() => appStoreActions.openSettingsTarget({ pane: 'voice', repoId: null })}
      >
        {t('settings.chat.names.openAiAddKey', 'Add it in Voice settings')}
      </Button>
    </div>
  ) : null

  return (
    <SettingsSwitchRow
      label={t('settings.chat.names.openAi', 'Generate chat titles with OpenAI')}
      description={t(
        'settings.chat.names.openAiDescription',
        'Replaces the naming method below on this computer. Sends the first message of each new chat to the OpenAI API for a short title. For a chat run by another agent, sends the task text each time it is given a task. Follow-up messages are not sent, and chats you named yourself send nothing. Uses the voice transcription key. Billed to your API balance, which can’t be limited to free credits.'
      )}
      note={note}
      checked={on}
      // Turning off stays possible without a key; turning on needs one.
      disabled={!on && !keyConfigured}
      onChange={(next) => write(next ? Date.now() : 0)}
    />
  )
}

/** Key status only: the secret itself never reaches the renderer. */
function useOpenAiKeyConfigured(fromSettings: boolean): boolean {
  const [configured, setConfigured] = useState(fromSettings)
  useEffect(() => {
    setConfigured(fromSettings)
    let cancelled = false
    void window.api?.speech
      ?.getOpenAiApiKeyStatus()
      .then((status) => {
        if (!cancelled) {
          setConfigured(status.configured)
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [fromSettings])
  return configured
}
