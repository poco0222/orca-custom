import { defineFixture } from '../../../../component-fixtures/component-fixture'
import type { UiLanguage } from '../../../../../../shared/i18n/ui-language'
import { getDefaultSettings } from '../../../../../../shared/orca-profiles/constants'
import { setRendererUiLanguage } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import { nativeChatAppearanceStyle } from '../../appearance/native-chat-appearance-style'
import { NativeChatComposerField } from '../editor/NativeChatComposerField'
import { NativeChatComposerDetails } from './NativeChatComposerDetails'
import {
  NativeChatDockJoinedCardFrame,
  NativeChatDockJoinedCardProvider
} from '../../pane/dock/native-chat-dock-joined-card'
import { NativeChatSlackMirrorContext } from '../../slack-mirror/native-chat-slack-mirror'
import { NativeChatAntigravityAuthContext } from '../../antigravity-auth/native-chat-antigravity-auth'
import {
  FIELD_BASE,
  LONG_BRANCH,
  SINGLE_ROW_TAB,
  SYNTHETIC_AUTH,
  SYNTHETIC_IMAGE,
  SYNTHETIC_SLACK,
  makeSingleRowStore,
  noop
} from './native-chat-composer-single-row-fixture'

const paint = (): Promise<void> =>
  new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))

type Scene = {
  width: number
  language?: UiLanguage
  branch?: string
  checkout?: string
  hostId?: 'local' | `ssh:${string}`
  folder?: boolean
  details?: boolean
  draft?: string
  attachments?: boolean
  isWorking?: boolean
  steerPreview?: 'queue' | 'steer' | null
  joinedCard?: boolean
  editSession?: boolean
  slackAndAuth?: boolean
  openWorkspacePopover?: boolean
  openPermissionMenu?: boolean
}

async function assertScene(
  frame: HTMLElement,
  opts: Required<
    Pick<
      Scene,
      | 'branch'
      | 'folder'
      | 'details'
      | 'draft'
      | 'attachments'
      | 'editSession'
      | 'slackAndAuth'
      | 'openWorkspacePopover'
      | 'openPermissionMenu'
    >
  >
): Promise<void> {
  if (opts.editSession) {
    if (frame.querySelector('[data-custom-composer-card]')) {
      throw new Error('Queued edit session must not enter single-row card mode')
    }
    return
  }
  const card = frame.querySelector<HTMLElement>('[data-custom-composer-card]')
  const footer = frame.querySelector<HTMLElement>('[data-custom-composer-footer]')
  if (!card || !footer) {
    throw new Error('Single-row composer card and merged footer must render')
  }
  const cardH = card.getBoundingClientRect().height
  const footerH = footer.getBoundingClientRect().height
  if (!opts.draft && !opts.attachments && (cardH < 44 || cardH > 54)) {
    throw new Error(`Expected ~48px single-line card height, got ${cardH}px`)
  }
  if (footerH > 26 || footer.scrollWidth > footer.clientWidth + 1) {
    throw new Error(
      `Footer geometry violated: h=${footerH} sw=${footer.scrollWidth}/${footer.clientWidth}`
    )
  }
  const middle = footer.querySelector<HTMLElement>('[data-composer-middle]')
  if (!opts.details && middle && getComputedStyle(middle).display !== 'none') {
    throw new Error('Middle workspace slot must collapse to zero when details are off')
  }
  if (opts.openWorkspacePopover) {
    footer.querySelector<HTMLButtonElement>('[data-custom-composer-workspace-trigger]')?.click()
    await paint()
    await paint()
    const pop = document.querySelector<HTMLElement>('[data-custom-composer-workspace-popover]')
    if (!pop || (!opts.folder && !pop.textContent?.includes(opts.branch))) {
      throw new Error('Workspace popover must open and show full branch')
    }
    if (opts.slackAndAuth && !pop.querySelector('[data-antigravity-auth-chip]')) {
      throw new Error('Workspace popover must keep Antigravity auth chip reachable')
    }
  }
  if (opts.openPermissionMenu) {
    const permBtn = footer.querySelector<HTMLButtonElement>(
      '[data-composer-control="permissions"] button'
    )
    permBtn?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }))
    await paint()
    await paint()
    if (!document.querySelector('[data-slot="dropdown-menu-content"]')) {
      throw new Error('Permission dropdown menu must open')
    }
  }
}

function singleRowFixture(opts: Scene) {
  const cfg: Required<Scene> = {
    language: 'zh',
    branch: 'feat/solid-glass-composer-preview',
    checkout: 'demo-git',
    hostId: 'local',
    folder: false,
    details: true,
    draft: '',
    attachments: false,
    isWorking: false,
    steerPreview: null,
    joinedCard: false,
    editSession: false,
    slackAndAuth: false,
    openWorkspacePopover: false,
    openPermissionMenu: false,
    ...opts
  }

  return defineFixture({
    width: cfg.width,
    store: makeSingleRowStore(cfg.checkout, cfg.branch, cfg.hostId, cfg.folder),
    setup: () => {
      useAppStore.setState((s) => ({
        settings: {
          ...getDefaultSettings('/home/fixture'),
          ...s.settings,
          uiLanguage: cfg.language,
          machineName: 'MacBook Pro',
          nativeChatComposerDetails: cfg.details
        }
      }))
    },
    render: () => (
      <div
        data-native-chat-root=""
        className="native-chat-appearance flex min-h-72 flex-col justify-end bg-chat-canvas"
        style={nativeChatAppearanceStyle({})}
      >
        <div className="px-4 pb-3 text-sm text-chat-foreground">
          把设置行与工作区信息合在一条 24px 底栏，同时保留真实权限、分支切换、语音与排队交互。
        </div>
        <NativeChatSlackMirrorContext value={cfg.slackAndAuth ? SYNTHETIC_SLACK : null}>
          <NativeChatAntigravityAuthContext value={cfg.slackAndAuth ? SYNTHETIC_AUTH : null}>
            <NativeChatDockJoinedCardProvider
              value={
                cfg.joinedCard
                  ? {
                      target: 'composer',
                      card: (
                        <NativeChatDockJoinedCardFrame className="px-3 py-2 text-muted-foreground">
                          会话额度已接近上限，稍后将自动续跑。
                        </NativeChatDockJoinedCardFrame>
                      )
                    }
                  : null
              }
            >
              <NativeChatComposerField
                {...FIELD_BASE}
                draftScopeKey={`fixture:single-row:${cfg.width}:${cfg.branch}:${cfg.details}:${cfg.editSession}`}
                textareaRef={{ current: null }}
                draft={cfg.draft}
                imageAttachments={
                  cfg.attachments
                    ? [
                        {
                          id: 'img-1',
                          path: '/preview/demo-git/shot.png',
                          previewUrl: SYNTHETIC_IMAGE
                        }
                      ]
                    : []
                }
                numberImages={cfg.attachments}
                sendButtonDisabled={!cfg.isWorking && !cfg.draft && !cfg.attachments}
                isWorking={cfg.isWorking}
                hasDraft={Boolean(cfg.draft || cfg.attachments)}
                steerPreview={cfg.steerPreview}
                editSession={cfg.editSession ? { cancel: noop } : undefined}
                workspaceFooter={
                  cfg.editSession ? undefined : (
                    <NativeChatComposerDetails
                      terminalTabId={SINGLE_ROW_TAB}
                      isWorking={cfg.isWorking}
                    />
                  )
                }
              />
            </NativeChatDockJoinedCardProvider>
          </NativeChatAntigravityAuthContext>
        </NativeChatSlackMirrorContext>
      </div>
    ),
    interact: async (frame) => {
      await setRendererUiLanguage(cfg.language)
      await paint()
      await paint()
      await assertScene(frame, cfg)
    }
  })
}

export const wide736 = singleRowFixture({ width: 736 })
export const medium600LongBranch = singleRowFixture({ width: 600, branch: LONG_BRANCH })
export const narrow360Popover = singleRowFixture({
  width: 360,
  branch: LONG_BRANCH,
  openWorkspacePopover: true
})
export const narrow320 = singleRowFixture({ width: 320, branch: LONG_BRANCH })
export const detailsOff736 = singleRowFixture({ width: 736, details: false })
export const multilineAttachments = singleRowFixture({
  width: 736,
  draft:
    '先对照单底行合并后的视觉重心与留白节奏；\n再核对 320px / 360px / 600px / 736px 下长分支、附件与多行末行按钮对齐。',
  attachments: true,
  isWorking: true
})
export const steerAndJoinedCard = singleRowFixture({
  width: 736,
  draft: '等这轮结束后顺手补齐截图证据',
  isWorking: true,
  steerPreview: 'queue',
  joinedCard: true
})
export const queuedEdit = singleRowFixture({
  width: 600,
  draft: '正在编辑排队中的消息',
  editSession: true
})
export const folderWorkspace = singleRowFixture({
  width: 600,
  folder: true,
  checkout: 'design-notes'
})
export const sshWorkspace = singleRowFixture({
  width: 600,
  hostId: 'ssh:build-box',
  branch: 'release/v1.4-custom'
})
export const slackAndAuth360 = singleRowFixture({
  width: 360,
  slackAndAuth: true,
  openWorkspacePopover: true
})
export const permissionMenuOpen = singleRowFixture({ width: 600, openPermissionMenu: true })
