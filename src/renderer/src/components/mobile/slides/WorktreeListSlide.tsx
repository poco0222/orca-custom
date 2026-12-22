import {
  ChevronDown,
  ChevronLeft,
  CircleUserRound,
  Filter,
  GitPullRequest,
  Layers,
  Pin,
  Plus,
  Search,
  SlidersHorizontal
} from 'lucide-react'
import { cn } from '../../../lib/class-names'
import { useTranslate } from '@/i18n/use-translate'

type Indicator = 'spinner' | 'green' | 'muted' | 'red'

type WorktreeRowProps = {
  indicator: Indicator
  name: string
  pr?: string
  repoColor: string
  repo: string
  branch: string
  preview?: string
  tcount?: number
  tapping?: boolean
}

export function WorktreeListSlide({ tapping }: { tapping: boolean }): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="mp-device-screen">
      <div className="mp-wl-chrome">
        <div className="mp-wl-statusrow">
          <button
            type="button"
            className="mp-wl-back"
            aria-label={t('auto.components.mobile.slides.WorktreeListSlide.cefd048225', 'Back')}
          >
            <ChevronLeft />
          </button>
          <div className="mp-wl-host">
            <span className="mp-status-dot is-green" />
            <span className="mp-wl-host-name">
              {t('auto.components.mobile.slides.WorktreeListSlide.b4271864bd', 'MacBook Pro')}
            </span>
          </div>
        </div>
        <div className="mp-wl-toolbar">
          <button type="button" className="mp-wl-chip">
            <Filter />
            {t('auto.components.mobile.slides.WorktreeListSlide.0e3e809a4b', 'Filter')}
          </button>
          <button type="button" className="mp-wl-button">
            <SlidersHorizontal />
            {t('auto.components.mobile.slides.WorktreeListSlide.17f9e0d226', 'Recent')}
          </button>
          <button type="button" className="mp-wl-button">
            <Layers />
            {t('auto.components.mobile.slides.WorktreeListSlide.22971156df', 'Repo')}
          </button>
          <span className="mp-wl-spacer" />
          <span className="mp-wl-icon">
            <CircleUserRound />
          </span>
          <span className="mp-wl-icon">
            <Plus />
          </span>
          <span className="mp-wl-icon">
            <Search />
          </span>
        </div>
      </div>

      <div className="mp-wl-section">
        <ChevronDown />
        <Pin style={{ marginLeft: 2 }} />
        <span style={{ marginLeft: 4 }}>
          {t('auto.components.mobile.slides.WorktreeListSlide.79a24ff530', 'Pinned')}
        </span>
        <span style={{ marginLeft: 4, color: 'var(--m-text-muted)' }}>3</span>
      </div>

      <div className="mp-wl-list">
        <WorktreeRow
          indicator="spinner"
          name="feat/mobile-page"
          pr="#2491"
          repoColor="#3b82f6"
          repo="orca"
          branch="feat/mobile-page"
          preview={t(
            'auto.components.mobile.slides.WorktreeListSlide.previewRefactorMock',
            'claude · refactoring v3 mock to use real screens…'
          )}
          tcount={2}
          tapping={tapping}
        />
        <div className="mp-wl-sep" />
        <WorktreeRow
          indicator="green"
          name="runtime/web-pairing"
          pr="#2487"
          repoColor="#22c55e"
          repo="orca"
          branch="feat/web-pairing"
          preview="$ pnpm test --filter web-runtime"
          tcount={1}
        />
        <div className="mp-wl-sep" />
        <WorktreeRow
          indicator="red"
          name="infra/notifier"
          repoColor="#f97316"
          repo="orca"
          branch="main"
          preview={t(
            'auto.components.mobile.slides.WorktreeListSlide.previewAwaitingPermission',
            'awaiting permission · sudo apt install'
          )}
          tcount={1}
        />
      </div>

      <div className="mp-wl-section">
        <ChevronDown />
        <span>{t('auto.components.mobile.slides.WorktreeListSlide.357a519567', 'Active')}</span>
        <span style={{ marginLeft: 4, color: 'var(--m-text-muted)' }}>37</span>
      </div>
      <div className="mp-wl-list">
        <WorktreeRow
          indicator="green"
          name="docs/styleguide-update"
          repoColor="#8b5cf6"
          repo="orca"
          branch="feat/styleguide"
          preview="$ pnpm lint"
          tcount={1}
        />
        <div className="mp-wl-sep" />
        <WorktreeRow
          indicator="muted"
          name="feat/runtime-perf"
          repoColor="#3b82f6"
          repo="orca"
          branch="feat/runtime-perf"
        />
        <div className="mp-wl-sep" />
        <WorktreeRow
          indicator="spinner"
          name="fix/notifier-cooldown"
          pr="#2483"
          repoColor="#f97316"
          repo="orca"
          branch="feat/notifier-cooldown"
          preview={t(
            'auto.components.mobile.slides.WorktreeListSlide.previewInvestigatingQueue',
            'claude · investigating macOS notification queue…'
          )}
          tcount={1}
        />
        <div className="mp-wl-sep" />
        <WorktreeRow
          indicator="muted"
          name="chore/deps-bump"
          repoColor="#22c55e"
          repo="orca"
          branch="feat/deps-bump"
        />
        <div className="mp-wl-sep" />
        <WorktreeRow
          indicator="green"
          name="experiment/ssh-multiplex"
          repoColor="#3b82f6"
          repo="orca"
          branch="feat/ssh-mux"
          preview="$ ssh -O check orca-relay"
          tcount={2}
        />
        <div className="mp-wl-sep" />
        <WorktreeRow
          indicator="muted"
          name="refactor/host-store"
          repoColor="#8b5cf6"
          repo="orca"
          branch="feat/host-store"
        />
      </div>
    </div>
  )
}

function WorktreeRow({
  indicator,
  name,
  pr,
  repoColor,
  repo,
  branch,
  preview,
  tcount,
  tapping
}: WorktreeRowProps): React.JSX.Element {
  return (
    <div className={cn('mp-wl-row', tapping && 'is-tapping')}>
      <div className="mp-wl-indicator">
        {indicator === 'spinner' ? (
          <div className="mp-wl-spinner" />
        ) : (
          <div className={cn('mp-wl-dot', `is-${indicator}`)} />
        )}
      </div>
      <div className="mp-wl-main">
        <div className="mp-wl-name-row">
          <div className="mp-wl-name">{name}</div>
          {pr ? (
            <div className="mp-wl-pr">
              <GitPullRequest />
              {pr}
            </div>
          ) : null}
        </div>
        <div className="mp-wl-meta-row">
          <span className="mp-repo-dot" style={{ background: repoColor }} />
          <span>{repo}</span>
          <span className="mp-wl-branch">{branch}</span>
        </div>
        {preview ? <div className="mp-wl-preview">{preview}</div> : null}
      </div>
      {tcount !== undefined ? <div className="mp-wl-tcount">{tcount}</div> : null}
    </div>
  )
}
