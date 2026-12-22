import { defineFixture } from '../../../component-fixtures/component-fixture'
import { i18n, loadRendererUiLanguage } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import { CustomUpdatePill } from '../../sidebar/updates/CustomUpdatePill'
import { CustomUpdateSettingsRow } from '../../settings/updates/CustomUpdateSettingsRow'
import { CustomUpdateCard } from './CustomUpdateCard'
import { Toaster } from '../../ui/sonner'
import type { QuitAndInstallAdmission } from '../../../../../shared/updater/update-status-types'
import { noteCustomUpdateNotice, type CustomUpdate } from './custom-update-model'

// Synthetic versions and digests only.
const DIGEST = 'sha256:0000000000000000000000000000000000000000000000000000000000000000'
const paint = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()))

type Probe = { calls: unknown[]; reply: QuitAndInstallAdmission }
type Opts = {
  engaged?: boolean
  locale?: 'zh'
  probe?: QuitAndInstallAdmission
  click?: string
  /** Status a check walks through: checking, then this result. */
  checkResult?: CustomUpdate
  /** Check, prepare and cancel requests reject, as an untrusted sender or failed setup would. */
  reject?: boolean
  toaster?: boolean
  /** The running package predates display labels. */
  legacy?: boolean
}
const setCustom = (custom: CustomUpdate): void =>
  useAppStore.setState({ updateStatus: { state: 'idle', custom } })

function surfaces(custom: CustomUpdate, opts: Opts = {}) {
  return defineFixture({
    width: 420,
    store: { updateStatus: { state: 'idle', custom } },
    setup: () => {
      if (opts.engaged) {
        noteCustomUpdateNotice()
      }
      // Records updater calls so a run can prove nothing restarts without a click.
      const probe: Probe = { calls: [], reply: opts.probe ?? { accepted: true } }
      Object.assign(window, { __customUpdateProbe: probe })
      const request = async (name: string): Promise<void> => {
        probe.calls.push(name)
        if (opts.reject) {
          throw new Error(`Synthetic ${name} rejection`)
        }
      }
      Object.assign(window.api.updater, {
        quitAndInstall: async (target?: { version: string; digest: string }) => {
          probe.calls.push(target)
          return probe.reply
        },
        cancelCustomUpdate: () => request('cancel'),
        download: () => request('download'),
        check: async () => {
          await request('check')
          if (opts.checkResult) {
            const result = opts.checkResult
            setCustom({ phase: 'checking' })
            setTimeout(() => setCustom(result), 50)
          }
        }
      })
    },
    render: () => (
      <div className="flex flex-col gap-3 p-3">
        <div className="bg-worktree-sidebar py-2">
          <CustomUpdatePill />
        </div>
        <div className="rounded-md border px-3">
          <CustomUpdateSettingsRow
            appVersion="1.4.311"
            displayVersion={opts.legacy ? null : { display: '1.4.318 RC1 (r37)', base: '1.4.311' }}
          />
        </div>
        <CustomUpdateCard />
        {opts.toaster && <Toaster />}
      </div>
    ),
    interact: async (frame) => {
      // Fixtures share one page, so pin the language every time.
      const locale = opts.locale ?? 'en'
      await loadRendererUiLanguage(locale)
      useAppStore.setState(({ settings }) =>
        settings ? { settings: { ...settings, uiLanguage: locale } } : {}
      )
      for (let attempt = 0; i18n.language !== locale && attempt < 120; attempt++) {
        await paint()
      }
      if (opts.click) {
        // The card's own button: the explicit click is the only path to a restart.
        const card = frame.querySelector('[data-custom-update-card]')
        const button = [...(card?.querySelectorAll('button') ?? [])].find(
          (node) => node.textContent === opts.click
        )
        button?.click()
        await new Promise((resolve) => setTimeout(resolve, 50))
      }
      await paint()
      await paint()
    }
  })
}

const building: CustomUpdate = { phase: 'building', version: '1.4.320', stage: 'fetch' }
const ready: CustomUpdate = { phase: 'ready', version: '1.4.320', digest: DIGEST }

export const checking = surfaces({ phase: 'checking' }, { engaged: true })
export const available = surfaces({ phase: 'available', version: '1.4.320' }, { engaged: true })
export const preparing = surfaces(building, { engaged: true, probe: { accepted: true } })
export const preparingZh = surfaces(building, { engaged: true, locale: 'zh' })
export const readyToRestart = surfaces(ready, { probe: { accepted: true } })
export const readyZh = surfaces(ready, { locale: 'zh' })
export const readyLabelledZh = surfaces(
  { ...ready, version: '1.4.311-r38', displayVersion: '1.4.318 RC1 (r38)' },
  { locale: 'zh' }
)
export const readyLegacy = surfaces({ ...ready, version: '1.4.311-r38' }, { legacy: true })
export const readyBusy = surfaces(
  { ...ready, digest: `${DIGEST}-busy` },
  { probe: { accepted: false, reason: 'busy' }, click: 'Restart and update' }
)
export const readyWithoutDigest = surfaces({ phase: 'ready', version: '1.4.320' })
export const installing = surfaces({ phase: 'installing', version: '1.4.320', digest: DIGEST })
export const failed = surfaces(
  { phase: 'error', message: 'Dependencies could not be installed.' },
  { engaged: true }
)
export const failedKeepsReady = surfaces(
  { phase: 'error', version: '1.4.320', digest: DIGEST, message: 'A newer check failed.' },
  { engaged: true }
)
export const upToDate = surfaces({ phase: 'current' }, { engaged: true })
export const backgroundQuiet = surfaces({ ...ready, quiet: true })
export const upToDateRecheck = surfaces(
  { phase: 'current' },
  {
    engaged: true,
    checkResult: { phase: 'current' }
  }
)
export const requestsRejected = surfaces(
  { phase: 'available', version: '1.4.320' },
  { reject: true, toaster: true }
)
export const requestsRejectedBuilding = surfaces(building, {
  engaged: true,
  reject: true,
  toaster: true
})
