import { TELEMETRY_INSTALL_ID_MAX_LENGTH } from './telemetry-settings-types'
import { z } from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

import type { eventSchemas } from './telemetry-event-registry'

export type EventMap = { [N in keyof typeof eventSchemas]: z.infer<(typeof eventSchemas)[N]> }
export type EventName = keyof EventMap
export type EventProps<N extends EventName> = EventMap[N]

// Inject only declared fields; strict schemas reject undeclared cohort properties.
// Derived from the compile-time-verified roster so importing this module does not materialize all event schemas.
const COHORT_EXTENDED_EVENTS = [
  'app_opened',
  'feature_interaction_usage_bucket_reached',
  'repo_added',
  'add_repo_setup_step_action',
  'add_repo_existing_workspaces_detected',
  'add_repo_default_checkout_handoff',
  'add_repo_nested_scan_result',
  'add_repo_nested_import_action',
  'add_repo_nested_import_result',
  'multi_repo_project_changed',
  'workspace_created',
  'workspace_create_failed',
  'setup_script_prompt_shown',
  'setup_script_prompt_action',
  'agent_started',
  'agent_prompt_sent',
  'agent_error',
  'orca_cli_feature_tip_shown',
  'orca_cli_feature_tip_setup_clicked',
  'orca_cli_feature_tip_setup_result',
  'cmd_j_palette_feature_tip_shown',
  'cmd_j_palette_feature_tip_acknowledged',
  'chat_ui_feature_tip_shown',
  'chat_ui_feature_tip_action',
  'chat_ui_feature_tip_exposure',
  'agent_default_surface_changed'
] as const
const COHORT_EXTENDED_SET: ReadonlySet<EventName> = new Set(COHORT_EXTENDED_EVENTS)

type _CohortExtendedRoster = (typeof COHORT_EXTENDED_EVENTS)[number]
// Strict empty payloads infer string index signatures; exclude those from keyed rosters.
type _KnownPayloadKeys<T> = string extends keyof T ? never : keyof T
type _DerivedCohortExtendedEvents = {
  [N in EventName]: 'nth_repo_added' extends _KnownPayloadKeys<EventMap[N]> ? N : never
}[EventName]
type _CohortExtendedRosterSync = _CohortExtendedRoster extends _DerivedCohortExtendedEvents
  ? _DerivedCohortExtendedEvents extends _CohortExtendedRoster
    ? true
    : never
  : never
const _cohortExtendedRosterSyncCheck: _CohortExtendedRosterSync = true
void _cohortExtendedRosterSyncCheck

export function isCohortExtendedEvent(name: EventName): boolean {
  return COHORT_EXTENDED_SET.has(name)
}

// Only official CI builds transmit; contributor/dev builds console-mirror, so no env discriminator is needed.
export const commonPropsSchema = lazyZodSchema(() =>
  z
    .object({
      app_version: z.string().max(64),
      platform: z.string().max(64),
      arch: z.string().max(64),
      os_release: z.string().max(64),
      // Empty IDs merge unrelated users/sessions in analytics.
      install_id: z.string().min(1).max(TELEMETRY_INSTALL_ID_MAX_LENGTH),
      session_id: z.string().min(1).max(64),
      orca_channel: z.enum(['stable', 'rc']),
      chat_ui_launch_tip_v1: z
        .enum([
          'control',
          'treatment',
          'treatment-live-switch',
          'treatment-swapped-buttons',
          'treatment-center'
        ])
        .optional(),
      chat_ui_launch_tip_button_emphasis_v1: z.enum(['normal', 'swapped']).optional(),
      chat_ui_launch_tip_rollout_v1: z.enum(['control', 'treatment']).optional(),
      chat_ui_launch_tip_targeting_v1: z
        .enum(['all', 'eligible-harnesses', 'not-switched'])
        .optional()
    })
    .strict()
)
export type CommonProps = z.infer<typeof commonPropsSchema>
