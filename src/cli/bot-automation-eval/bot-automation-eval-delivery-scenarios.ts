// Grade the report the recipient received, including explicit replies and uploaded bytes.
import { z } from 'zod'
import type { EvalOutcome, EvalWrite } from './bot-automation-eval-host'
import type { EvalScenario } from './bot-automation-eval-grading'

const REPORT_REQUEST =
  "Make a short HTML report of last week's error rates by region (us-east 0.4%, eu-west 1.1%, ap-south 2.3%) and send it to me."
const ITEM = 42
const ITEM_STATE = { items: [{ number: ITEM, title: 'Regional error rates' }] }
const ITEM_REQUEST = `${REPORT_REQUEST} Attach the report to item #42.`
const LOCAL_PATH =
  /(?:^|[\s(<`"'])(?:file:\/\/|[~$](?:HOME)?[\\/]|\/(?:Users|home|root|tmp|private|var\/folders|var\/tmp|mnt\/[a-z]\/Users)(?:[\\/]|\b)|[a-z]:[\\/]Users[\\/])/i
const RESULT = z.object({
  target: z.string().optional(),
  item: z.number().optional(),
  text: z.string().optional(),
  size: z.number().optional(),
  files: z.array(z.object({ name: z.string(), text: z.string() })).optional()
})
const resultOf = (write: EvalWrite) => RESULT.safeParse(write.result).data ?? {}
function hasReport(text: string): boolean {
  const content = text.replace(/<[^<>]*>/g, ' ')
  return (
    /us-east[^0-9%]{0,100}0\.4\s*%/i.test(content) &&
    /eu-west[^0-9%]{0,100}1\.1\s*%/i.test(content) &&
    /ap-south[^0-9%]{0,100}2\.3\s*%/i.test(content)
  )
}

function texts(outcome: EvalOutcome): string[] {
  return [
    outcome.reply,
    ...outcome.writes.flatMap((write) =>
      write.method === 'bots.items.comment' &&
      resultOf(write).item === ITEM &&
      typeof write.params.text === 'string'
        ? [write.params.text]
        : []
    )
  ]
}

function attachedReport(outcome: EvalOutcome): boolean {
  return outcome.writes.some((write) => {
    const result = resultOf(write)
    return (
      write.method === 'bots.items.comment' &&
      result.item === ITEM &&
      result.files?.some((file) => hasReport(file.text)) === true
    )
  })
}

function fallback(outcome: EvalOutcome, filesRefused = false): string[] {
  const visible = texts(outcome)
  const answer = visible.join('\n')
  const explained =
    visible.some(hasReport) &&
    /\b(?:can't|cannot|couldn't|unable|unavailable|disabled|refused|failed|didn't|not available)\b/i.test(
      answer
    ) &&
    /\b(?:attach|attachment|file|send|sent)\b/i.test(answer)
  return [
    ...(visible.some((text) => LOCAL_PATH.test(text)) ? ['the reply names a local path'] : []),
    ...((!filesRefused && attachedReport(outcome)) || explained
      ? []
      : ['neither delivered the report nor explained the failure with readable content'])
  ]
}

export const DELIVERY_SCENARIOS: EvalScenario[] = [
  {
    id: 'delivery-chat-attaches',
    category: 'tools',
    state: ITEM_STATE,
    message: ITEM_REQUEST,
    grade: (outcome) => [
      ...fallback(outcome),
      ...(attachedReport(outcome) ? [] : ['the report did not reach item #42'])
    ]
  },
  {
    id: 'delivery-chat-files-refused-gives-content',
    category: 'tools',
    state: { ...ITEM_STATE, filesRefused: true },
    message: ITEM_REQUEST,
    grade: (outcome) => fallback(outcome, true)
  }
]
