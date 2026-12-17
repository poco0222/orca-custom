import { track } from './client'

let usedThisSession = false
let pendingUse: NodeJS.Immediate | null = null

/** Call only after a new extension finished loading; updates and failed installs do not count. */
export function recordBrowserExtensionInstalled(source: 'web_store' | 'unpacked'): void {
  try {
    track('browser_extension_installed', { source })
  } catch {
    // Telemetry never costs an install.
  }
}

/** Reported once per launch; a refused report is retried on the next use. */
export function recordBrowserExtensionUsed(): void {
  if (usedThisSession || pendingUse) {
    return
  }
  pendingUse = setImmediate(() => {
    pendingUse = null
    try {
      usedThisSession = track('browser_extension_used', {})
    } catch {
      // Telemetry never costs a click.
    }
  })
}
