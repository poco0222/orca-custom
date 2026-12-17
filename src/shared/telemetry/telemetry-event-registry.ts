import {
  automaticAccountSwitchAttemptSchema,
  automaticAccountSwitchContinuedSchema,
  automaticAccountSwitchLimitReachedSchema,
  automaticAccountSwitchingSettingChangedSchema
} from './schemas/telemetry-automatic-account-switch-event-schemas'
import { agentShareFailedSchema } from './schemas/telemetry-agent-share-event-schemas'
import { codexHistoryMoveStatusSchema } from './schemas/telemetry-codex-history-move-event-schemas'
import { codexHistoryCopiesCleanupSchema } from './schemas/telemetry-codex-history-copies-event-schemas'
import { agentTokenUsageDailySchema } from './schemas/telemetry-agent-token-usage-schema'
import { codexLegacyHistoryImportSchema } from './schemas/telemetry-codex-legacy-history-event-schemas'
import { legacyJournalRetirementTelemetrySchema } from './schemas/telemetry-legacy-journal-retirement-schema'
import {
  chatHistoryCleanupRunSchema,
  deletedChatsDiscardSchema
} from './schemas/telemetry-deleted-chats-event-schemas'
import {
  agentDashboardActiveSchema,
  agentDashboardEnabledSchema,
  agentDashboardOpenedSchema
} from './schemas/telemetry-agent-dashboard-event-schemas'
import {
  agentErrorSchema,
  agentPromptSentSchema,
  agentStartedSchema,
  appOpenedSchema,
  featureInteractionUsageBucketReachedSchema,
  repoAddedSchema,
  workspaceCreatedSchema
} from './schemas/telemetry-app-event-schemas'
import {
  agentHookInstallFailedSchema,
  agentHookTransportBlockedSchema,
  agentHookUnattributedSchema,
  codexTrustGrantSchema,
  daemonAdoptedSchema,
  daemonAsyncIoHealthSchema,
  daemonAuditEligibilitySchema,
  daemonFolderAccessNoticeSchema,
  daemonLifecycleSchema,
  daemonPtyCwdDenialCaptureSchema,
  daemonPtyCwdVerdictSchema,
  daemonStartFailedSchema,
  mainThreadHangDetectedSchema,
  profileStateAuthoritySelectedSchema,
  remoteOutboundBudgetCloseSchema,
  runtimeRpcStartFailedSchema,
  settingsChangedSchema
} from './schemas/telemetry-daemon-event-schemas'
import {
  codexServerLaunchedSchema,
  codexSharedServerProblemSchema,
  rustNativeDaemonLaunchSchema
} from './schemas/telemetry-daemon-runtime-event-schemas'
import {
  bunAotRuntimeHealthSchema,
  bunAotRuntimeLifecycleSchema
} from './schemas/telemetry-bun-aot-event-schemas'
import {
  editorExternalChangeConflictActionSchema,
  editorExternalChangeConflictShownSchema,
  terminalPaneSplitSchema,
  toastActionOverModalSchema
} from './schemas/telemetry-feature-education-event-schemas'
import {
  chatUiFeatureTipActionSchema,
  chatUiFeatureTipExposureSchema,
  agentDefaultSurfaceChangedSchema,
  chatUiFeatureTipShownSchema,
  cmdJPaletteFeatureTipAcknowledgedSchema,
  cmdJPaletteFeatureTipShownSchema,
  mobileSessionOpenedSchema,
  nativeChatMessageSentSchema,
  nativeChatPickerItemAcceptedSchema,
  nativeChatPickerAcceptsDailySchema,
  nativeChatToggledSchema,
  orcaCliFeatureTipSetupClickedSchema,
  orcaCliFeatureTipSetupResultSchema,
  orcaCliFeatureTipShownSchema,
  telemetryOptedInSchema,
  telemetryOptedOutSchema
} from './schemas/telemetry-native-feature-event-schemas'
import {
  addRepoDefaultCheckoutHandoffSchema,
  addRepoExistingWorkspacesDetectedSchema,
  addRepoNestedImportActionSchema,
  addRepoNestedImportResultSchema,
  addRepoNestedScanResultSchema,
  addRepoSetupStepActionEventSchema,
  multiRepoProjectChangedSchema,
  setupScriptPromptActionSchema,
  setupScriptPromptShownSchema,
  workspaceCreateFailedSchema
} from './schemas/telemetry-repository-event-schemas'
import { pluginInstalledSchema } from './schemas/telemetry-plugin-event-schemas'
import { browserExtensionsEventSchemas } from '../browser/extensions/browser-extension-events'
import {
  firstAgentInteractionSchema,
  meaningfulActivityDaySchema
} from './schemas/telemetry-protected-milestone-schemas'
import { sshRemoteRuntimeResolvedSchema } from './schemas/telemetry-ssh-runtime-event-schemas'
import { wslUsageSnapshotSchema } from './schemas/telemetry-wsl-usage-event-schemas'
import {
  worktreeCardsIntroActionSchema,
  worktreeCardStyleChangedSchema
} from './schemas/telemetry-worktree-card-event-schemas'
import { workspaceCreateMoreSchema } from './schemas/telemetry-workspace-create-schemas'
import { appRailAutoHideToggledSchema } from './schemas/telemetry-app-rail-event-schemas'
import {
  sshHostServerConversionSchema,
  sshHostServerDecidedSchema,
  sshHostServerDeployFailedSchema,
  sshHostServerMoveSchema,
  sshHostServerLegacyRelayBridgeSchema
} from './schemas/telemetry-ssh-host-server-event-schemas'
import {
  wslMoveHostHealthSchema,
  wslMoveOrchestratorSchema,
  wslMoveUndoSchema,
  wslMoveSchema
} from './schemas/telemetry-wsl-move-event-schemas'

// Breaking payload changes require a new event name to keep historical rows distinguishable; optional additions are safe.
export const eventSchemas = {
  agent_dashboard_active: agentDashboardActiveSchema,
  agent_dashboard_enabled: agentDashboardEnabledSchema,
  agent_dashboard_opened: agentDashboardOpenedSchema,
  app_opened: appOpenedSchema,
  feature_interaction_usage_bucket_reached: featureInteractionUsageBucketReachedSchema,
  first_agent_interaction: firstAgentInteractionSchema,
  meaningful_activity_day: meaningfulActivityDaySchema,

  repo_added: repoAddedSchema,
  add_repo_setup_step_action: addRepoSetupStepActionEventSchema,
  add_repo_existing_workspaces_detected: addRepoExistingWorkspacesDetectedSchema,
  add_repo_default_checkout_handoff: addRepoDefaultCheckoutHandoffSchema,
  add_repo_nested_scan_result: addRepoNestedScanResultSchema,
  add_repo_nested_import_action: addRepoNestedImportActionSchema,
  add_repo_nested_import_result: addRepoNestedImportResultSchema,
  multi_repo_project_changed: multiRepoProjectChangedSchema,
  workspace_created: workspaceCreatedSchema,
  workspace_create_failed: workspaceCreateFailedSchema,
  workspace_create_more: workspaceCreateMoreSchema,
  setup_script_prompt_shown: setupScriptPromptShownSchema,
  setup_script_prompt_action: setupScriptPromptActionSchema,

  agent_token_usage_daily: agentTokenUsageDailySchema,
  agent_started: agentStartedSchema,
  agent_prompt_sent: agentPromptSentSchema,
  agent_error: agentErrorSchema,
  agent_hook_install_failed: agentHookInstallFailedSchema,
  agent_hook_unattributed: agentHookUnattributedSchema,
  agent_hook_transport_blocked: agentHookTransportBlockedSchema,

  daemon_start_failed: daemonStartFailedSchema,
  rust_native_daemon_launch: rustNativeDaemonLaunchSchema,
  bun_aot_runtime_lifecycle: bunAotRuntimeLifecycleSchema,
  bun_aot_runtime_health: bunAotRuntimeHealthSchema,
  main_thread_hang_detected: mainThreadHangDetectedSchema,
  daemon_lifecycle: daemonLifecycleSchema,
  daemon_adopted: daemonAdoptedSchema,
  daemon_async_io_health: daemonAsyncIoHealthSchema,
  daemon_pty_cwd_denied: daemonPtyCwdVerdictSchema,
  daemon_pty_cwd_readable: daemonPtyCwdVerdictSchema,
  daemon_pty_cwd_denial_capture: daemonPtyCwdDenialCaptureSchema,
  daemon_folder_access_notice: daemonFolderAccessNoticeSchema,
  daemon_audit_eligibility: daemonAuditEligibilitySchema,
  runtime_rpc_start_failed: runtimeRpcStartFailedSchema,
  remote_outbound_budget_close: remoteOutboundBudgetCloseSchema,
  profile_state_authority_selected: profileStateAuthoritySelectedSchema,

  codex_trust_grant: codexTrustGrantSchema,
  codex_server_launched: codexServerLaunchedSchema,
  codex_shared_server_problem: codexSharedServerProblemSchema,

  settings_changed: settingsChangedSchema,
  worktree_card_style_changed: worktreeCardStyleChangedSchema,
  worktree_cards_intro_action: worktreeCardsIntroActionSchema,
  app_rail_auto_hide_toggled: appRailAutoHideToggledSchema,

  native_chat_toggled: nativeChatToggledSchema,
  native_chat_message_sent: nativeChatMessageSentSchema,
  // Main-owned provider-accepted prompts; legacy message_sent includes commands and queued writes.
  native_chat_prompt_submitted: nativeChatMessageSentSchema,
  native_chat_picker_item_accepted: nativeChatPickerItemAcceptedSchema,
  native_chat_picker_accepts_daily: nativeChatPickerAcceptsDailySchema,
  mobile_session_opened: mobileSessionOpenedSchema,

  telemetry_opted_in: telemetryOptedInSchema,
  telemetry_opted_out: telemetryOptedOutSchema,

  orca_cli_feature_tip_shown: orcaCliFeatureTipShownSchema,
  orca_cli_feature_tip_setup_clicked: orcaCliFeatureTipSetupClickedSchema,
  orca_cli_feature_tip_setup_result: orcaCliFeatureTipSetupResultSchema,
  cmd_j_palette_feature_tip_shown: cmdJPaletteFeatureTipShownSchema,
  cmd_j_palette_feature_tip_acknowledged: cmdJPaletteFeatureTipAcknowledgedSchema,
  chat_ui_feature_tip_shown: chatUiFeatureTipShownSchema,
  chat_ui_feature_tip_action: chatUiFeatureTipActionSchema,
  chat_ui_feature_tip_exposure: chatUiFeatureTipExposureSchema,
  agent_default_surface_changed: agentDefaultSurfaceChangedSchema,

  terminal_pane_split: terminalPaneSplitSchema,
  toast_action_over_modal: toastActionOverModalSchema,

  editor_external_change_conflict_shown: editorExternalChangeConflictShownSchema,
  editor_external_change_conflict_action: editorExternalChangeConflictActionSchema,

  ssh_remote_runtime_resolved: sshRemoteRuntimeResolvedSchema,
  ssh_host_server_decided: sshHostServerDecidedSchema,
  ssh_host_server_conversion: sshHostServerConversionSchema,
  ssh_host_server_deploy_failed: sshHostServerDeployFailedSchema,
  agent_share_failed: agentShareFailedSchema,
  ssh_host_server_move: sshHostServerMoveSchema,
  ssh_host_server_legacy_relay_bridge: sshHostServerLegacyRelayBridgeSchema,

  wsl_move: wslMoveSchema,
  wsl_move_orchestrator: wslMoveOrchestratorSchema,
  wsl_move_undo: wslMoveUndoSchema,
  wsl_move_host_health: wslMoveHostHealthSchema,

  wsl_usage_snapshot: wslUsageSnapshotSchema,

  codex_legacy_history_import: codexLegacyHistoryImportSchema,
  legacy_journal_retirement: legacyJournalRetirementTelemetrySchema,
  chat_history_cleanup_run: chatHistoryCleanupRunSchema,
  deleted_chats_discard: deletedChatsDiscardSchema,

  plugin_installed: pluginInstalledSchema,

  codex_history_move_status: codexHistoryMoveStatusSchema,
  codex_history_copies_cleanup: codexHistoryCopiesCleanupSchema,

  automatic_account_switch_attempt: automaticAccountSwitchAttemptSchema,
  automatic_account_switch_continued: automaticAccountSwitchContinuedSchema,
  automatic_account_switch_limit_reached: automaticAccountSwitchLimitReachedSchema,
  automatic_account_switching_setting_changed: automaticAccountSwitchingSettingChangedSchema,

  ...browserExtensionsEventSchemas
} as const
