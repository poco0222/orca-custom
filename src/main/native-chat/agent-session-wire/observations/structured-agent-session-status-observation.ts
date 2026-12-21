/** Host-only request identity; it never enters a status or wire frame. */
export type StructuredAgentSessionStatusObserverOptions = {
  replay: boolean
  acceptedSendKey?: string
  firstInputSubmissionKey?: string | null
}
