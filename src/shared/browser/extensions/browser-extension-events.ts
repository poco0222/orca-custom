import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'

export const BROWSER_EXTENSIONS_WEB_STORE_SOURCES = ['toolbar_menu', 'settings'] as const
export type BrowserExtensionsWebStoreSource = (typeof BROWSER_EXTENSIONS_WEB_STORE_SOURCES)[number]

export const browserExtensionsEventSchemas = {
  browser_extensions_web_store_opened: lazyZodSchema(() =>
    z.object({ source: z.enum(BROWSER_EXTENSIONS_WEB_STORE_SOURCES) }).strict()
  ),
  browser_extension_installed: lazyZodSchema(() =>
    z.object({ source: z.enum(['web_store', 'unpacked']) }).strict()
  ),
  browser_extension_used: lazyZodSchema(() => z.object({}).strict())
}
