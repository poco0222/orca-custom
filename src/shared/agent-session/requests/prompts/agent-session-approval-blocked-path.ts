import { approvalDetailPreview } from './agent-session-approval-detail-preview'
import { isPlanApprovalSubject } from './agent-session-approval-subject'
import { readShellApprovalDetail } from './agent-session-approval-shell-detail'
import type { AgentJournalApprovalSubject } from '../../journal/agent-session-journal-approval-subject'

export type ApprovalCardText = {
  blockedPath?: string
  toolName?: string
  description?: string
  decisionReason?: string
  subject?: AgentJournalApprovalSubject
  detail?: string
}

/** The path an approval needs access to, or null when the card's own text already shows it. */
export function approvalBlockedPathToShow(approval: ApprovalCardText): string | null {
  const path = approval.blockedPath
  if (!path) {
    return null
  }
  // Visible = the path appears verbatim, or JSON-escaped (tool input renders as JSON), in text the card draws.
  const forms = [path, JSON.stringify(path).slice(1, -1)]
  const plan = isPlanApprovalSubject(approval.subject) ? approval.subject : null
  const shell =
    !plan && approval.detail !== undefined
      ? readShellApprovalDetail(approval.detail, approval.toolName, approval.description)
      : null
  if (
    shell &&
    forms.some((form) => containsWholePath(approvalDetailPreview(shell.command), form, true))
  ) {
    return null
  }
  const drawn = plan
    ? [plan.text, plan.filePath]
    : shell
      ? [shell.otherArguments ?? undefined]
      : [approval.detail === undefined ? undefined : approvalDetailPreview(approval.detail)]
  const shown = [approval.description, approval.decisionReason, ...drawn].some(
    (text) => text !== undefined && forms.some((form) => containsWholePath(text, form))
  )
  return shown ? null : path
}

// Characters that usually come before a path. '/', '\' and ':' are left out so the tail of a longer path
// ('/etc/passwd' in '/work/etc/passwd', '\Users' in 'C:\Users') never counts as shown.
const PATH_START = /[\s'"`(=,[<>|;&@]/
// A backslash also starts a JSON escape (`\\`, `\"`) after the escaped form.
const PATH_END = /[\s'"`/\\]/

/** Whether `path` occurs in `text` as a whole path, not inside a longer one ('/srv/data' in '/srv/data-old'). */
function containsWholePath(text: string, path: string, shell = false): boolean {
  for (let at = text.indexOf(path); at !== -1; at = text.indexOf(path, at + 1)) {
    const previous = text[at - 1]
    const next = text[at + path.length]
    // Only infer a shell boundary in unambiguous text. Quoted filenames can contain separators.
    const shellEnd =
      shell && next !== undefined && /[);|&><]/.test(next) && !/['"`]/.test(text.slice(0, at))
    if (
      (previous === undefined || PATH_START.test(previous)) &&
      (next === undefined || PATH_END.test(next) || shellEnd)
    ) {
      return true
    }
  }
  return false
}
