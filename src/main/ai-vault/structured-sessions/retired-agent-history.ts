// Keep history identity and detection of old resume commands independent of installable adapters.
import { parseClaudeResumeArgs } from '../../claude/claude-cli-conversations'
import { sessionIdFromFileName } from '../parsing/session-scanner-accumulator'
import {
  resumeInvocationFromOptions,
  sessionFileResumeTargetMatches,
  titleSearchResumeAsTargetless,
  type StructuredAgentResumeInvocation,
  type StructuredAgentSessionHistory
} from '../../native-chat/conversation-adoption/structured-agent-cli-conversations'

// Session History doesn't list Auggie's sessions, but a terminal resume still reaches the chat's
// `sessions-v2` store. `--session` names a file path or an ID prefix.
export const AUGGIE_SESSION_HISTORY: StructuredAgentSessionHistory = {
  rowAgents: [],
  resumeAgents: ['aug'],
  rowSessionId: (link) => link.handle.nativeId,
  parseResumeArgs: (args) =>
    resumeInvocationFromOptions(args, {
      targetless: ['-c', '--continue', '-r', '--resume'],
      markers: ['--session']
    }),
  resumeTargetMatches: sessionFileResumeTargetMatches
}

// Chats and terminals share Cline's session store; `cline --id <id>` resumes one.
export const CLINE_SESSION_HISTORY: StructuredAgentSessionHistory = {
  rowAgents: ['cline'],
  rowSessionId: (link) => link.handle.nativeId,
  parseResumeArgs: (args) =>
    resumeInvocationFromOptions(args, { targetless: [], markers: ['--id'] })
}

// Chats and terminals share CodeBuddy's session store, which Session History lists.
export const CODEBUDDY_SESSION_HISTORY: StructuredAgentSessionHistory = {
  rowAgents: ['codebuddy'],
  rowSessionId: (link) => link.handle.nativeId,
  parseResumeArgs: parseCodeBuddyResumeArgs
}

// Same flag names as Claude Code, but a fork without a --resume ID reads the --session-id
// conversation and writes a random new one, and outside a fork --session-id wins over --resume.
function parseCodeBuddyResumeArgs(args: readonly string[]): StructuredAgentResumeInvocation | null {
  const folded = args.map((token) => token.toLowerCase())
  const sessionId = resumeInvocationFromOptions(folded, {
    targetless: [],
    markers: ['--session-id']
  })
  if (!folded.includes('--fork-session')) {
    return sessionId ?? parseClaudeResumeArgs(folded)
  }
  const resumeId = resumeInvocationFromOptions(folded, {
    targetless: [],
    markers: ['--resume', '-r']
  })
  return resumeId?.target ? sessionId : null
}

// Chats and terminals share Copilot's session store; `--resume` also takes ID prefixes.
export const COPILOT_SESSION_HISTORY: StructuredAgentSessionHistory = {
  rowAgents: ['copilot'],
  rowSessionId: (link) => link.handle.nativeId,
  parseResumeArgs: (args) =>
    resumeInvocationFromOptions(args, {
      targetless: ['--continue'],
      markers: ['-r', '--resume', '--session-id']
    }),
  resumeTargetMatches: sessionFileResumeTargetMatches
}

// `--resume <id>` reads the terminal store; it cannot open a chat's ACP session.
export const CURSOR_SESSION_HISTORY: StructuredAgentSessionHistory = {
  rowAgents: ['cursor'],
  rowSessionId: (link) => link.handle.nativeId,
  parseResumeArgs: () => null
}

// Chats and terminals share Devin's session store; `--resume` reopens a session by its id.
export const DEVIN_SESSION_HISTORY: StructuredAgentSessionHistory = {
  rowAgents: ['devin'],
  rowSessionId: (link) => link.handle.nativeId,
  parseResumeArgs: (args) =>
    resumeInvocationFromOptions(args, {
      targetless: ['-c', '--continue'],
      markers: ['-r', '--resume']
    })
}

// Chats and terminals share Droid's session store; `droid resume <id>` is `--resume <id>`.
export const DROID_SESSION_HISTORY: StructuredAgentSessionHistory = {
  rowAgents: ['droid'],
  rowSessionId: (link) => link.handle.nativeId,
  parseResumeArgs: (args) =>
    resumeInvocationFromOptions(args[0] === 'resume' ? ['--resume', ...args.slice(1)] : args, {
      targetless: ['--last'],
      markers: ['-r', '--resume']
    })
}

// Goose's identifier flags can resume any stored session, including an ACP session an Orca chat owns;
// `--fork` copies the session into a new ID instead.
function parseGooseResumeArgs(args: readonly string[]): StructuredAgentResumeInvocation | null {
  if ((!args.includes('--resume') && !args.includes('-r')) || args.includes('--fork')) {
    return null
  }
  return resumeInvocationFromOptions(args, {
    targetless: [],
    markers: ['--session-id', '--id', '-n', '--name', '--path']
  })
}

export const GOOSE_SESSION_HISTORY: StructuredAgentSessionHistory = {
  rowAgents: [],
  resumeAgents: ['goose'],
  rowSessionId: (link) => link.handle.nativeId,
  parseResumeArgs: parseGooseResumeArgs,
  // Goose resolves IDs exactly, and `--path` resumes the file stem as the ID.
  resumeTargetMatches: (target, id) =>
    sessionIdFromFileName(target).toLowerCase() === id.toLowerCase()
}

// UUID, CLI/gateway/compression `YYYYMMDD_HHMMSS_<hex>`, canonical `local-<64 hex>`, cron `cron_<job>_YYYYMMDD_HHMMSS`.
const HERMES_SESSION_ID =
  /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\d{8}_\d{6}_[0-9a-f]+|local-[0-9a-f]{64}|cron_[a-z0-9][a-z0-9._-]*_\d{8}_\d{6})$/i

const HERMES_SHORT_RESUME_OR_CONTINUE = /^-[wQvV]*(c|r)/

function readFollowingHermesResumeTarget(
  args: readonly string[],
  start: number,
  beforeTerminator: boolean
): { target: string | null; nextIndex: number } {
  let end = start
  let words = 0
  let first: string | null = null
  while (end + 1 < args.length) {
    const next = args[end + 1]!
    // Hermes strips `-p`/`--profile` before `--` prior to coalescing unquoted title words.
    if (beforeTerminator && (next === '-p' || next === '--profile')) {
      end += end + 2 < args.length ? 2 : 1
      continue
    }
    if (
      beforeTerminator &&
      (next.startsWith('--profile=') || (next.startsWith('-p') && next.length > 2))
    ) {
      end += 1
      continue
    }
    if (next.startsWith('-') || next === 'chat') {
      break
    }
    end += 1
    words += 1
    first ??= next
  }
  return { target: words === 1 ? first : null, nextIndex: end }
}

// Hermes resolves non-ID `-r`/`-c` values as titles, `latest`, or short `local-` prefixes.
function parseHermesResumeArgs(args: readonly string[]): StructuredAgentResumeInvocation | null {
  let sawContinue = false
  let resumeTarget: string | null | undefined
  let sawTerminator = false

  for (let i = 0; i < args.length; i += 1) {
    const token = args[i]!
    if (token === '--') {
      // Python 3.12+ argparse hands `-- chat <flags>` to the chat subparser; any other `--` ends options.
      if (!sawTerminator && args[i + 1] === 'chat') {
        sawTerminator = true
        i += 1
        continue
      }
      break
    }
    const eq = token.indexOf('=')
    const name = eq === -1 ? token : token.slice(0, eq)
    if (name.length >= 4 && '--continue'.startsWith(name)) {
      sawContinue = true
      continue
    }
    if (name.length >= 5 && '--resume'.startsWith(name)) {
      if (eq !== -1) {
        const value = token.slice(eq + 1)
        resumeTarget = value.length > 0 ? value : null
      } else {
        const read = readFollowingHermesResumeTarget(args, i, !sawTerminator)
        resumeTarget = read.target
        i = read.nextIndex
      }
      continue
    }
    const short = HERMES_SHORT_RESUME_OR_CONTINUE.exec(token)
    if (!short) {
      continue
    }
    if (short[1] === 'c') {
      sawContinue = true
      continue
    }
    const rest = token.slice(short[0].length)
    if (rest.length > 0) {
      if (rest.startsWith('=') && short[0] !== '-r') {
        resumeTarget = null
      } else {
        const value = rest.startsWith('=') ? rest.slice(1) : rest
        resumeTarget = value.length > 0 ? value : null
      }
    } else {
      const read = readFollowingHermesResumeTarget(args, i, !sawTerminator)
      resumeTarget = read.target
      i = read.nextIndex
    }
  }

  if (sawContinue) {
    return { target: null }
  }
  if (resumeTarget === undefined) {
    return null
  }
  return resumeTarget && HERMES_SESSION_ID.test(resumeTarget)
    ? { target: resumeTarget }
    : { target: null }
}

export const HERMES_SESSION_HISTORY: StructuredAgentSessionHistory = {
  rowAgents: ['hermes'],
  rowSessionId: (link) => link.handle.nativeId,
  parseResumeArgs: parseHermesResumeArgs,
  parseResumeAfterTerminator: true
}

// Chats and terminals share Kimi's session store and `session_<uuid>` ids.
export const KIMI_SESSION_HISTORY: StructuredAgentSessionHistory = {
  rowAgents: ['kimi'],
  rowSessionId: (link) => link.handle.nativeId,
  parseResumeArgs: (args) =>
    resumeInvocationFromOptions(args, {
      targetless: ['-c', '--continue'],
      markers: ['-S', '--session', '-r', '--resume']
    })
}

// Chats and terminals share Kiro's session store and `sess_<uuid>` ids.
export const KIRO_SESSION_HISTORY: StructuredAgentSessionHistory = {
  rowAgents: ['kiro'],
  rowSessionId: (link) => link.handle.nativeId,
  parseResumeArgs: (args) =>
    resumeInvocationFromOptions(args, {
      targetless: ['-r', '--resume', '--resume-picker'],
      markers: ['--resume-id']
    })
}

// Qoder CLI CN keeps sessions under `$QODERCN_CONFIG_DIR` (default `~/.qoder-cn`); Session History
// does not scan `qoder-cn` rows yet, while `resumeAgents` still guards terminal resumes.
export const QODER_CN_SESSION_HISTORY: StructuredAgentSessionHistory = {
  rowAgents: [],
  resumeAgents: ['qoder-cn'],
  rowSessionId: (link) => link.handle.nativeId,
  parseResumeArgs: (args) =>
    resumeInvocationFromOptions(args, {
      targetless: ['-c', '--continue'],
      markers: ['-r', '--resume']
    })
}

// Chats and terminals share QWEN_HOME's session store; Session History does not list Qwen rows yet,
// while `resumeAgents` still guards terminal resumes.
export const QWEN_CODE_SESSION_HISTORY: StructuredAgentSessionHistory = {
  rowAgents: [],
  resumeAgents: ['qwen-code'],
  rowSessionId: (link) => link.handle.nativeId,
  parseResumeArgs: (args) => {
    // `--fork-session` copies the source into a new session id, so it writes no owned one.
    if (args.includes('--fork-session')) {
      return null
    }
    return titleSearchResumeAsTargetless(
      resumeInvocationFromOptions(args, {
        targetless: ['-c', '--continue'],
        markers: ['-r', '--resume']
      })
    )
  }
}
