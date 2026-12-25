import { mainI18n, prepareEarlyMainUiLanguage, translateMain } from '../i18n/main-i18n'

export type KeychainWaitState = 'waiting' | 'denied' | 'locked'

const ACTION_SCHEME = 'orca-keychain-wait:'
const ACTION_URLS = {
  retry: `${ACTION_SCHEME}//retry`,
  quit: `${ACTION_SCHEME}//quit`
} as const

// Hugeicons key-round, as in the app's icon set.
const KEY_ICON =
  '<path d="M15 15.5a6.5 6.5 0 1 0-6.385-5.278c.142.75.214 1.125.14 1.362s-.283.448-.704.869l-4.378 4.375c-.579.578-.868.867-1.02 1.235s-.153.777-.153 1.595V21.5H6v-2h2v-2h2l1.553-1.552c.42-.42.63-.63.867-.702c.237-.073.612-.002 1.36.14q.594.113 1.22.114"/><path d="M18 7.5a1.5 1.5 0 1 1-3 0a1.5 1.5 0 0 1 3 0Z"/>'

function messages(): Record<KeychainWaitState, { title: string; detail: string }> {
  return {
    waiting: {
      title: translateMain('keychainWait.waitingTitle', 'Waiting for the keychain'),
      detail: translateMain(
        'keychainWait.waitingDetail',
        'If macOS asks for access, choose Allow to continue. Allowing it just this once is fine.'
      )
    },
    // macOS reports a locked keychain as denied too, so neither message says who refused or why.
    denied: {
      title: translateMain('keychainWait.deniedTitle', 'Keychain access was not granted'),
      detail: translateMain(
        'keychainWait.deniedDetail',
        'Orca needs its existing key to start. If your login keychain is locked, unlock it, then request access again.'
      )
    },
    locked: {
      title: translateMain(
        'keychainWait.lockedTitle',
        'macOS cannot ask for keychain access right now'
      ),
      detail: translateMain(
        'keychainWait.lockedDetail',
        'Orca needs its existing key to start. If your login keychain is locked, unlock it, then request access again.'
      )
    }
  }
}

function escapeHtml(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

function messageMarkup(): string {
  return Object.entries(messages())
    .map(
      ([state, { title, detail }]) => `<section data-for="${state}">
<span class="mark"><svg viewBox="0 0 24 24" aria-hidden="true">${KEY_ICON}</svg></span>
<div><h1>${escapeHtml(title)}</h1><p>${escapeHtml(detail)}</p></div>
</section>`
    )
    .join('')
}

// Colors mirror the --orca-security-* tokens in main.css, which this page cannot load.
const page = (): string => `<!doctype html>
<html lang="${mainI18n.language}" data-state="waiting">
<head>
<meta charset="utf-8">
<meta name="color-scheme" content="light dark">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; form-action ${ACTION_SCHEME}; base-uri 'none'">
<title>Orca Custom</title>
<style>
:root { --background: #fff; --foreground: #0a0a0a; --muted: #f5f5f5; --muted-foreground: #696969; --primary: #171717; --primary-foreground: #fafafa; --accent: #f5f5f5; --border: #e5e5e5; --ring: #a1a1a1; --warning: color-mix(in srgb, #ca8a04 70%, var(--foreground)); }
@media (prefers-color-scheme: dark) {
  :root { --background: #171717; --foreground: #f0f0f0; --muted: #262626; --muted-foreground: #acacac; --primary: #e5e5e5; --primary-foreground: #171717; --accent: #262626; --border: rgb(255 255 255 / 0.07); --ring: #737373; --warning: #eab308; }
}
* { box-sizing: border-box; margin: 0; }
html { height: 100%; background: var(--background); color: var(--foreground); font: 13px/20px -apple-system, BlinkMacSystemFont, sans-serif; -webkit-app-region: drag; user-select: none; cursor: default; }
body { display: flex; flex-direction: column; min-height: 100%; padding: 44px 24px 20px; }
main { display: grid; }
section { grid-area: 1 / 1; display: flex; gap: 14px; visibility: hidden; }
[data-state='waiting'] [data-for='waiting'], [data-state='denied'] [data-for='denied'], [data-state='locked'] [data-for='locked'] { visibility: visible; }
.mark { position: relative; flex: none; display: grid; place-items: center; width: 36px; height: 36px; border-radius: 50%; background: var(--muted); }
svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
[data-for='denied'] .mark, [data-for='locked'] .mark { color: var(--warning); }
[data-for='waiting'] .mark::after { content: ''; position: absolute; inset: 0; border: 1.5px solid transparent; border-top-color: var(--muted-foreground); border-radius: 50%; animation: turn 1.2s linear infinite; }
@keyframes turn { to { transform: rotate(1turn); } }
h1 { font-size: 14px; font-weight: 600; }
p { margin-top: 4px; color: var(--muted-foreground); text-wrap: pretty; }
form { display: flex; align-items: center; gap: 8px; margin-top: auto; padding-top: 16px; }
small { flex: 1; color: var(--muted-foreground); font-size: 11px; line-height: 16px; }
button { flex: none; height: 32px; padding: 0 12px; border: 0; border-radius: 8px; background: transparent; color: inherit; font: inherit; font-weight: 500; -webkit-app-region: no-drag; }
button:hover { background: var(--accent); }
button:focus-visible { outline: 2px solid var(--ring); outline-offset: 2px; }
.primary { background: var(--primary); color: var(--primary-foreground); }
.primary:hover { background: color-mix(in srgb, var(--primary) 90%, transparent); }
button:disabled { opacity: 0.5; pointer-events: none; }
@media (prefers-reduced-motion: reduce) { .mark::after { animation: none !important; } }
</style>
</head>
<body>
<main role="status">${messageMarkup()}</main>
<form method="post">
<small>${escapeHtml(translateMain('keychainWait.passwordNote', 'Only macOS asks for your password'))}</small>
<button formaction="${ACTION_URLS.quit}">${escapeHtml(translateMain('keychainWait.quit', 'Quit'))}</button>
<button id="retry" class="primary" formaction="${ACTION_URLS.retry}" disabled>${escapeHtml(translateMain('keychainWait.retry', 'Request again'))}</button>
</form>
</body>
</html>`

/** Uses the system language: saved settings stay unread until the keychain is unlocked. */
export async function keychainWaitPageUrl(): Promise<string> {
  await prepareEarlyMainUiLanguage()
  return `data:text/html;charset=utf-8,${encodeURIComponent(page())}`
}

export const KEYCHAIN_WAIT_HEIGHT_SCRIPT = 'document.documentElement.scrollHeight'

export function keychainWaitAction(url: string): keyof typeof ACTION_URLS | null {
  return url === ACTION_URLS.retry ? 'retry' : url === ACTION_URLS.quit ? 'quit' : null
}

export function keychainWaitStateScript(state: KeychainWaitState): string {
  const waiting = state === 'waiting'
  return `(() => {
  document.documentElement.dataset.state = ${JSON.stringify(state)};
  const retry = document.getElementById('retry');
  retry.disabled = ${waiting};
  ${waiting ? '' : 'retry.focus();'}
})()`
}
