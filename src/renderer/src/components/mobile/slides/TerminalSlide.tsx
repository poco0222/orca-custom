import { ArrowUp, ChevronLeft, File, Folder, GitBranch, Mic, Plus, Smartphone } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'

// Mock terminal session: the phone shows what the desktop sends as-is, so names, terminal output
// and key caps stay in English on purpose. Do not translate them or route them through t().
const WORKTREE = 'feat/mobile-page'
const TABS = { agent: 'claude', shell: 'shell', plan: 'PLAN.md' }
const TRANSCRIPT = {
  user: 'dev@mac',
  cwd: 'orca/feat-mobile-page',
  command: 'claude',
  readTool: 'Read',
  editTool: 'Edit',
  bashTool: 'Bash',
  editedFile: 'mobile/orca-mobile-sidebar-mock-v3.html',
  readOutput: '⎿ Read 2103 lines',
  editOutput: '⎿ Replaced pair-scan slide with terminal session',
  testCommand: 'pnpm test --filter mobile',
  pass: 'PASS',
  hostStoreTest: 'src/transport/host-store.test.ts',
  worktreeCacheTest: 'src/cache/worktree-cache.test.ts',
  testSummary: '14 passed, 1 skipped (1.8s)',
  // One paragraph so it wraps at the frame width, like the agent's own output does.
  reply:
    "I've replaced the pair-scan slide with a high-fidelity terminal screen. Tokyonight palette, Menlo, real claude tool-call formatting. Want me to add the diff next?"
}
const ACCESSORY_KEYS = ['Esc', 'Tab', '⌫', '↑', '↓', '←', '→', 'Ctrl+C']

export function TerminalSlide(): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="mp-device-screen">
      <div className="mp-session-chrome">
        <div className="mp-session-topbar">
          <button
            type="button"
            className="mp-session-back"
            aria-label={t('auto.components.mobile.slides.TerminalSlide.8fd998acd3', 'Back')}
          >
            <ChevronLeft />
          </button>
          <div className="mp-session-title-block">
            <div className="mp-session-title">{WORKTREE}</div>
            <div className="mp-session-meta-row">
              <span className="mp-status-dot is-green" />
              <span>
                {t(
                  'auto.components.mobile.slides.TerminalSlide.8d6516312d',
                  '2 terminals · claude active'
                )}
              </span>
            </div>
          </div>
          <button
            type="button"
            className="mp-session-iconbtn"
            aria-label={t(
              'auto.components.mobile.slides.TerminalSlide.94febb0976',
              'Source control'
            )}
          >
            <GitBranch />
          </button>
          <button
            type="button"
            className="mp-session-iconbtn"
            aria-label={t('auto.components.mobile.slides.TerminalSlide.606aa93192', 'Files')}
          >
            <Folder />
          </button>
        </div>

        <div className="mp-session-tabbar">
          <div className="mp-session-tab is-active">{TABS.agent}</div>
          <div className="mp-session-tab">
            <span>{TABS.shell}</span>
          </div>
          <div className="mp-session-tab">
            <File />
            <span>{TABS.plan}</span>
          </div>
          <div className="mp-session-tab-add">
            <Plus />
          </div>
        </div>
      </div>

      <div className="mp-terminal">
        <span className="mp-term-line">
          <span className="mp-term-prompt">{TRANSCRIPT.user}</span>{' '}
          <span className="mp-term-dim">{TRANSCRIPT.cwd}</span>{' '}
          <span className="mp-term-prompt">$</span>{' '}
          <span className="mp-term-cmd">{TRANSCRIPT.command}</span>
        </span>
        <span className="mp-term-line" />
        <span className="mp-term-line">
          <span className="mp-term-tool">●</span>{' '}
          <span className="mp-term-mid">{TRANSCRIPT.readTool}</span>{' '}
          <span className="mp-term-dim">{TRANSCRIPT.editedFile}</span>
        </span>
        <span className="mp-term-line">
          {'  '}
          <span className="mp-term-comment">{TRANSCRIPT.readOutput}</span>
        </span>
        <span className="mp-term-line" />
        <span className="mp-term-line">
          <span className="mp-term-tool">●</span>{' '}
          <span className="mp-term-mid">{TRANSCRIPT.editTool}</span>{' '}
          <span className="mp-term-dim">{TRANSCRIPT.editedFile}</span>
        </span>
        <span className="mp-term-line">
          {'  '}
          <span className="mp-term-comment">{TRANSCRIPT.editOutput}</span>
        </span>
        <span className="mp-term-line" />
        <span className="mp-term-line">
          <span className="mp-term-tool">●</span>{' '}
          <span className="mp-term-mid">{TRANSCRIPT.bashTool}</span>{' '}
          <span className="mp-term-dim">{TRANSCRIPT.testCommand}</span>
        </span>
        <span className="mp-term-line">
          {'  '}
          <span className="mp-term-comment">⎿ </span>
          <span className="mp-term-ok">{TRANSCRIPT.pass}</span>
          <span className="mp-term-comment"> {TRANSCRIPT.hostStoreTest}</span>
        </span>
        <span className="mp-term-line">
          {'     '}
          <span className="mp-term-ok">{TRANSCRIPT.pass}</span>
          <span className="mp-term-comment"> {TRANSCRIPT.worktreeCacheTest}</span>
        </span>
        <span className="mp-term-line">
          {'     '}
          <span className="mp-term-warn">●</span>
          <span className="mp-term-comment"> {TRANSCRIPT.testSummary}</span>
        </span>
        <span className="mp-term-line" />
        <span className="mp-term-line">
          <span className="mp-term-mid">{TRANSCRIPT.reply}</span>
        </span>
        <span className="mp-term-line" />
        <span className="mp-term-line">
          <span className="mp-term-prompt">›</span> <span className="mp-term-cursor" />
        </span>
      </div>

      <div className="mp-accessory-bar">
        <div className="mp-accessory-content">
          <div
            className="mp-accessory-key is-icon"
            aria-label={t(
              'auto.components.mobile.slides.TerminalSlide.985373052e',
              'Switch to phone mode'
            )}
          >
            <Smartphone />
          </div>
          <div className="mp-accessory-key">
            {t('auto.components.mobile.slides.TerminalSlide.fa22927f13', 'Paste')}
          </div>
          {ACCESSORY_KEYS.map((key) => (
            <div key={key} className="mp-accessory-key">
              {key}
            </div>
          ))}
        </div>
      </div>

      <div className="mp-input-bar">
        <div className="mp-text-input">
          {t('auto.components.mobile.slides.TerminalSlide.29f2d13839', 'Type a command…')}
        </div>
        <div
          className="mp-round-button"
          aria-label={t(
            'auto.components.mobile.slides.TerminalSlide.69334b4b10',
            'Voice dictation'
          )}
        >
          <Mic />
        </div>
        <div
          className="mp-round-button"
          aria-label={t('auto.components.mobile.slides.TerminalSlide.0bb39f8fe6', 'Send')}
        >
          <ArrowUp />
        </div>
      </div>
    </div>
  )
}
