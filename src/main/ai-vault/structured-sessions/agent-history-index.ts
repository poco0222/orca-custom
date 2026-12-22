import type { StructuredAgentId } from '../../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle'
import type { StructuredAgentSessionHistory } from '../../native-chat/conversation-adoption/structured-agent-cli-conversations'
import { STRUCTURED_AGENT_RUNTIME_METADATA } from '../../runtime/agent-session/installation/structured-agent-runtime-metadata'
import {
  OPENCODE_SESSION_HISTORY,
  openCodeForkSessionHistory
} from '../../opencode/transcripts/opencode-session-history'
import { PI_SESSION_HISTORY } from '../../pi/transcripts/pi-session-history'
import { OMP_SESSION_HISTORY } from '../../omp/omp-session-history'
import {
  AUGGIE_SESSION_HISTORY,
  CLINE_SESSION_HISTORY,
  CODEBUDDY_SESSION_HISTORY,
  COPILOT_SESSION_HISTORY,
  CURSOR_SESSION_HISTORY,
  DEVIN_SESSION_HISTORY,
  DROID_SESSION_HISTORY,
  GOOSE_SESSION_HISTORY,
  HERMES_SESSION_HISTORY,
  KIMI_SESSION_HISTORY,
  KIRO_SESSION_HISTORY,
  QODER_CN_SESSION_HISTORY,
  QWEN_CODE_SESSION_HISTORY
} from './retired-agent-history'

// Only history readers and writer-conflict checks use this index. It grants no launch capability.
export const agentHistoryIndex: ReadonlyMap<StructuredAgentId, StructuredAgentSessionHistory> =
  new Map<StructuredAgentId, StructuredAgentSessionHistory>([
    ['aug', AUGGIE_SESSION_HISTORY],
    ['cline', CLINE_SESSION_HISTORY],
    ['codebuddy', CODEBUDDY_SESSION_HISTORY],
    ['copilot', COPILOT_SESSION_HISTORY],
    ['cursor', CURSOR_SESSION_HISTORY],
    ['devin', DEVIN_SESSION_HISTORY],
    ['droid', DROID_SESSION_HISTORY],
    ['goose', GOOSE_SESSION_HISTORY],
    ['hermes', HERMES_SESSION_HISTORY],
    ['kimi', KIMI_SESSION_HISTORY],
    ['kiro', KIRO_SESSION_HISTORY],
    ['qoder-cn', QODER_CN_SESSION_HISTORY],
    ['qwen-code', QWEN_CODE_SESSION_HISTORY],
    ['opencode', OPENCODE_SESSION_HISTORY],
    ['opencode2', OPENCODE_SESSION_HISTORY],
    ['pi', PI_SESSION_HISTORY],
    ['omp', OMP_SESSION_HISTORY],
    ['kilo', openCodeForkSessionHistory('kilo')],
    ['mimo-code', openCodeForkSessionHistory('mimo-code')],
    ...STRUCTURED_AGENT_RUNTIME_METADATA.map(
      ({ definition, sessionHistory }) => [definition.agent, sessionHistory] as const
    )
  ])
