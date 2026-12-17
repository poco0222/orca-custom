import { ModalBoundary, OverlayBoundary } from './root-surfaces/app-root-surface-boundaries'
import { memo, Suspense } from 'react'
import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'
import { useTranslate } from '@/i18n/use-translate'
import { CrashReportDialog } from '../components/crash-report/CrashReportDialog'
import { MarkdownTemplatePicker } from '../components/editor/markdown/documents/MarkdownTemplatePicker'
import RecentTabSwitcher from '../components/tab-bar/recent-switcher/RecentTabSwitcher'
import { SkillFreshnessUpdateDialogHost } from '../components/skills/freshness/SkillFreshnessUpdateDialogHost'
import { NativeChatResumeToasts } from '../components/native-chat-recovery/toast/NativeChatResumeToastHost'
import { McpStaleTerminalsStartupOffer } from '../components/settings/mcp-servers/McpStaleTerminalsStartupOffer'
import { LanguagePackDiscoveryHost } from '../components/languages/LanguagePackDiscoveryHost'
import { PluginInstallTrustDialogHost } from '../components/plugins/dialogs/PluginInstallTrustDialogHost'
import { TelemetryFirstLaunchSurface } from '../components/telemetry-consent/TelemetryFirstLaunchSurface'
import { ZoomOverlay } from './chrome/ZoomOverlay'
import { HistorySwipeIndicator } from './chrome/HistorySwipeIndicator'
import { WslMoveDialogHost } from '../components/wsl-move/WslMoveDialog'
import { AgentCliUpdateFailedDialogHost } from '../components/agent-cli-update/AgentCliUpdateFailedDialogHost'
import { OrcaYamlTrustDialogHost } from '../components/sidebar/workspace-creation/hook-trust/OrcaYamlTrustDialogHost'
import { MacosUpdateRequirementHost } from '../components/macos-update-requirement/MacosUpdateRequirementHost'
import { shouldRenderPetOverlay } from '../components/pet/pet-overlay-visibility'
import { isSingleWorkspaceWindow } from '@/lib/workspace/ownership/window-ownership-client'
import { useAppStore } from '../store/index'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { shouldMountUpdateCardForStatus } from './root-surfaces/update-notification-visibility'
import { useLazyModalMounts } from './root-surfaces/use-lazy-modal-mounts'
import { AppNotificationCards } from './root-surfaces/AppNotificationCards'
import { WorktreeJumpPalette } from '../components/worktree-jump/worktree-jump-palette-preload'
import { WorktreeJumpPaletteLoadingFallback } from '../components/worktree-jump/WorktreeJumpPaletteLoadingFallback'
import { NewWorkspaceComposerModal } from '../components/new-workspace/composer/new-workspace-composer-modal-preload'
import { NewWorkspaceComposerLoadingFallback } from '../components/new-workspace/composer/NewWorkspaceComposerLoadingFallback'
import { AiVaultSessionHistoryDialog } from '../components/right-sidebar/ai-vault/session-list/agent-session-history-dialog-preload'
import { usePrefetchAvatarCapability } from '../components/bots/avatar-generation-capability-store'
import { useLocalAgentCliUpdateCheck } from '../components/agent-cli-update/use-local-agent-cli-update-check'
import * as surfaceSettings from './root-surfaces/app-root-surface-settings'
import type { FloatingWorkspacePanelState } from '../components/floating-terminal/workspace/use-floating-workspace-panel'
import type { StartupFeatureTips } from './startup/use-startup-feature-tips'

import {
  AddProjectFromFolderDialog,
  AddRepoDialog,
  DeleteOldOrcaChatsDialog,
  DeleteWorktreeDialog,
  DiagramViewerModal,
  DictationController,
  FeatureTipsModal,
  FloatingTerminalPanel,
  NativeChatAccountUsageDialog,
  NodeDistMirrorDialog,
  NonGitFolderDialog,
  PetOverlay,
  PreservedBranchBatchReviewModal,
  ProjectAddedDialog,
  QuickOpen,
  RemoteServerUpdateDialog,
  SshPassphraseDialog,
  StatusBar,
  WorkspaceCleanupDialog
} from './root-surfaces/app-root-lazy-surfaces'

const WorkspaceCleanupSetupDialog = lazyWithRetry(
  () => import('../components/settings/workspace-cleanup/WorkspaceCleanupSetupDialog'),
  { reloadKey: 'workspace-cleanup-setup-dialog' }
)

/** Keep root overlays in stable sibling order; fetch gated chunks only when their surfaces can appear. Memoized so active-workspace App renders skip every root overlay. */
export const AppRootSurfaces = memo(function AppRootSurfaces({
  floatingWorkspace,
  startupFeatureTips
}: {
  floatingWorkspace: FloatingWorkspacePanelState
  startupFeatureTips: StartupFeatureTips
}): React.JSX.Element {
  const t = useTranslate()
  const { mountedLazyModalIds, shouldMountAddRepoDialog } = useLazyModalMounts()
  usePrefetchAvatarCapability()
  useLocalAgentCliUpdateCheck()
  const activeView = useAppStoreKey('activeView')
  const activeModal = useAppStoreKey('activeModal')
  // Subscribe only to consumed settings so unrelated preferences cannot rerender every overlay.
  const shouldMountDictation = useAppStore(
    (s) => surfaceSettings.selectAppRootSurfaceVoiceEnabled(s) || s.dictationState !== 'idle'
  )
  const petEnabled = useAppStore(surfaceSettings.selectAppRootSurfacePetEnabled)
  const telemetryOptedIn = useAppStore(surfaceSettings.selectAppRootSurfaceTelemetryOptedIn)
  const statusBarVisible = useAppStoreKey('statusBarVisible')
  const persistedUIReady = useAppStoreKey('persistedUIReady')
  const petVisible = useAppStoreKey('petVisible')
  const shouldMountUpdateCard = useAppStoreKey('updateStatus', (updateStatus) =>
    shouldMountUpdateCardForStatus(updateStatus)
  )
  const hasSshCredentialRequest = useAppStoreKey(
    'sshCredentialQueue',
    (sshCredentialQueue) => sshCredentialQueue.length > 0
  )
  const remoteServerUpdateDialogOpen = useAppStoreKey('remoteServerUpdateDialogOpen')

  return (
    <>
      {floatingWorkspace.shouldMountPanel ? (
        <Suspense fallback={null}>
          <OverlayBoundary
            boundaryId="overlay.floating-workspace"
            resetKey={floatingWorkspace.open}
            title={t('auto.App.1b3024bcd6', 'The floating workspace hit an error.')}
            description={t(
              'auto.App.7cbfbf622f',
              'Retry the floating workspace or close and reopen it.'
            )}
          >
            <FloatingTerminalPanel
              open={floatingWorkspace.open}
              onOpenChange={floatingWorkspace.setOpenWithFocus}
            />
          </OverlayBoundary>
        </Suspense>
      ) : null}
      {statusBarVisible && !isSingleWorkspaceWindow() ? (
        <Suspense fallback={<div className="h-6 min-h-[24px] shrink-0 bg-shell-frame" />}>
          <OverlayBoundary
            boundaryId="overlay.status-bar"
            resetKey={activeView}
            title={t('auto.App.2e8ff36f94', 'The status bar hit an error.')}
            description={t('auto.App.8a023cea1f', 'Retry the status bar to remount its controls.')}
          >
            <StatusBar floatingTerminalOpen={floatingWorkspace.open} />
          </OverlayBoundary>
        </Suspense>
      ) : null}
      {activeModal === 'new-workspace-composer' ? (
        <Suspense fallback={<NewWorkspaceComposerLoadingFallback />}>
          <ModalBoundary boundaryId="modal.new-workspace-composer" resetKey>
            <NewWorkspaceComposerModal />
          </ModalBoundary>
        </Suspense>
      ) : null}
      <Suspense fallback={null}>
        {shouldMountAddRepoDialog ? (
          <ModalBoundary boundaryId="modal.add-repo" resetKey={activeModal === 'add-repo'}>
            <AddRepoDialog />
          </ModalBoundary>
        ) : null}
        {/* Settings can add projects without Sidebar; host its handoff dialogs here too. */}
        {activeModal === 'confirm-non-git-folder' ? (
          <ModalBoundary boundaryId="modal.confirm-non-git-folder" resetKey>
            <NonGitFolderDialog />
          </ModalBoundary>
        ) : null}
        {activeModal === 'confirm-add-project-from-folder' ? (
          <ModalBoundary boundaryId="modal.confirm-add-project-from-folder" resetKey>
            <AddProjectFromFolderDialog />
          </ModalBoundary>
        ) : null}
        {activeModal === 'project-added' ? (
          <ModalBoundary boundaryId="modal.project-added" resetKey>
            <ProjectAddedDialog />
          </ModalBoundary>
        ) : null}
        {/* Root hosting prevents chat capture handlers receiving /resume and /usage dialog events. */}
        {activeModal === 'agent-session-history' ? (
          <ModalBoundary boundaryId="modal.agent-session-history" resetKey>
            <AiVaultSessionHistoryDialog />
          </ModalBoundary>
        ) : null}
        {activeModal === 'chat-account-usage' ? (
          <ModalBoundary boundaryId="modal.chat-account-usage" resetKey>
            <NativeChatAccountUsageDialog />
          </ModalBoundary>
        ) : null}
        {/* Own store, not activeModal: another modal must never evict a running move. */}
        <WslMoveDialogHost />
        {/* Opened by toast, SSH host row and terminal pane. */}
        {activeModal === 'node-dist-mirror' ? (
          <ModalBoundary boundaryId="modal.node-dist-mirror" resetKey>
            <NodeDistMirrorDialog />
          </ModalBoundary>
        ) : null}
        <AgentCliUpdateFailedDialogHost />
        {/* The viewer must outlive the virtualized chat row that opened it. */}
        {activeModal === 'diagram-viewer' ? (
          <ModalBoundary boundaryId="modal.diagram-viewer" resetKey>
            <DiagramViewerModal />
          </ModalBoundary>
        ) : null}
      </Suspense>
      {/* Keep lazy root surfaces under the shared Radix Tooltip provider. */}
      <Suspense fallback={null}>
        {mountedLazyModalIds.has('workspace-cleanup') ? (
          <ModalBoundary
            boundaryId="modal.workspace-cleanup"
            resetKey={activeModal === 'workspace-cleanup'}
          >
            <WorkspaceCleanupDialog />
          </ModalBoundary>
        ) : null}
        {activeModal === 'workspace-cleanup-setup' ? (
          <ModalBoundary boundaryId="modal.workspace-cleanup-setup" resetKey>
            <WorkspaceCleanupSetupDialog />
          </ModalBoundary>
        ) : null}
        {mountedLazyModalIds.has('quick-open') ? (
          <ModalBoundary boundaryId="modal.quick-open" resetKey={activeModal === 'quick-open'}>
            <QuickOpen />
          </ModalBoundary>
        ) : null}
        {mountedLazyModalIds.has('feature-tips') ? (
          <ModalBoundary boundaryId="modal.feature-tips" resetKey={activeModal === 'feature-tips'}>
            <FeatureTipsModal />
          </ModalBoundary>
        ) : null}
      </Suspense>
      {mountedLazyModalIds.has('worktree-palette') ? (
        <Suspense
          fallback={
            activeModal === 'worktree-palette' ? <WorktreeJumpPaletteLoadingFallback /> : null
          }
        >
          <ModalBoundary
            boundaryId="modal.worktree-palette"
            resetKey={activeModal === 'worktree-palette'}
          >
            <WorktreeJumpPalette />
          </ModalBoundary>
        </Suspense>
      ) : null}
      {/* Wait for UI hydration so default visibility cannot flash a saved-hidden pet. */}
      {shouldRenderPetOverlay({ persistedUIReady, petEnabled, petVisible }) ? (
        <Suspense fallback={null}>
          <OverlayBoundary boundaryId="overlay.pet" resetKey={petVisible}>
            <PetOverlay />
          </OverlayBoundary>
        </Suspense>
      ) : null}
      <MacosUpdateRequirementHost />
      <AppNotificationCards
        activeView={activeView}
        shouldMountUpdateCard={shouldMountUpdateCard}
        chatUiHereCornerCardOpen={startupFeatureTips.chatUiHereCornerCardOpen}
        onChatUiHereCornerCardClose={() => startupFeatureTips.setChatUiHereCornerCardOpen(false)}
      />
      <OverlayBoundary boundaryId="overlay.native-chat-resume-on-restart" resetKey={activeView}>
        <NativeChatResumeToasts />
        <McpStaleTerminalsStartupOffer />
      </OverlayBoundary>
      <LanguagePackDiscoveryHost />
      <PluginInstallTrustDialogHost />
      {/* Mount once per session; the internal gate selects pre-telemetry users (telemetry-plan.md §First-launch experience). */}
      <OverlayBoundary boundaryId="overlay.telemetry-first-launch" resetKey={telemetryOptedIn}>
        <TelemetryFirstLaunchSurface />
      </OverlayBoundary>
      <OverlayBoundary boundaryId="overlay.zoom" resetKey={activeView}>
        <ZoomOverlay />
      </OverlayBoundary>
      <OverlayBoundary boundaryId="overlay.history-swipe" resetKey>
        <HistorySwipeIndicator />
      </OverlayBoundary>
      <Suspense fallback={null}>
        {activeModal === 'delete-old-orca-chats' ? (
          <ModalBoundary boundaryId="modal.delete-old-orca-chats" resetKey>
            <DeleteOldOrcaChatsDialog />
          </ModalBoundary>
        ) : null}
        {activeModal === 'delete-worktree' ? (
          <ModalBoundary boundaryId="modal.delete-worktree" resetKey>
            <DeleteWorktreeDialog />
          </ModalBoundary>
        ) : null}
        {activeModal === 'preserved-branch-review' ? (
          <ModalBoundary boundaryId="modal.preserved-branch-review" resetKey>
            <PreservedBranchBatchReviewModal />
          </ModalBoundary>
        ) : null}
        <OrcaYamlTrustDialogHost />
      </Suspense>
      {hasSshCredentialRequest ? (
        <Suspense fallback={null}>
          <ModalBoundary boundaryId="modal.ssh-passphrase" resetKey={activeModal}>
            <SshPassphraseDialog />
          </ModalBoundary>
        </Suspense>
      ) : null}
      <ModalBoundary boundaryId="modal.markdown-template-picker" resetKey={activeModal}>
        <MarkdownTemplatePicker />
      </ModalBoundary>
      <ModalBoundary
        boundaryId="modal.crash-report"
        reportAsCrash={false}
        resetKey={activeModal}
        title={t('auto.App.722d03aa62', 'The crash report dialog hit an error.')}
        description={t(
          'auto.App.acd66311dc',
          'Use the Help menu after retrying if you still need diagnostics.'
        )}
      >
        <CrashReportDialog />
      </ModalBoundary>
      {shouldMountDictation && (
        <Suspense fallback={null}>
          <OverlayBoundary boundaryId="overlay.dictation" resetKey={activeView}>
            <DictationController />
          </OverlayBoundary>
        </Suspense>
      )}
      <OverlayBoundary boundaryId="overlay.recent-tab-switcher" resetKey={activeView}>
        <RecentTabSwitcher />
      </OverlayBoundary>
      {/* Its live terminal requires the link-routing preference context. */}
      <OverlayBoundary boundaryId="overlay.skill-freshness-update-dialog">
        <SkillFreshnessUpdateDialogHost />
      </OverlayBoundary>
      {remoteServerUpdateDialogOpen && (
        <Suspense fallback={null}>
          <OverlayBoundary boundaryId="overlay.remote-server-update-dialog">
            <RemoteServerUpdateDialog />
          </OverlayBoundary>
        </Suspense>
      )}
    </>
  )
})
