import type { EventProps } from '../../../../shared/telemetry/telemetry-event-classification'
import { track } from './telemetry'

export function trackBrowserExtensionsWebStoreOpened(
  source: EventProps<'browser_extensions_web_store_opened'>['source']
): void {
  track('browser_extensions_web_store_opened', { source })
}
