import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { track } from '@/diagnostics/telemetry/telemetry'
import { tuiAgentToAgentKind } from '../../../../../../shared/agent-status/identity/agent-kind'
import { copyDroppedTextAction } from '@/lib/agent-session/launch/prompt/launch-agent-paste-timeout-notice'
import type { TuiAgent } from '../../../../../../shared/agent-launch/catalog/tui-agent'

export function showAutomationPromptNotSentToast(agent: TuiAgent, prompt: string): void {
  toast.message(
    translate(
      'auto.lib.launch.agent.background.session.4ca0651d56',
      "Your automation prompt wasn't sent — open the workspace and paste it."
    ),
    copyDroppedTextAction(prompt)
  )
  track('agent_error', {
    error_class: 'paste_readiness_timeout',
    agent_kind: tuiAgentToAgentKind(agent)
  })
}
