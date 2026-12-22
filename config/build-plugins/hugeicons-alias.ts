import { resolve } from 'node:path'
import type { Plugin } from 'vite'

// From cwd, like its sibling plugins: electron-vite bundles the config, which rewrites import.meta.dirname.
const HUGEICONS_ENTRY = resolve('src/renderer/src/components/icons/hugeicons/hugeicons.ts')

/** The exact specifier only; tsconfig `paths` mirrors it, so an unmapped icon name fails typecheck and build. */
export function createHugeiconsAliasPlugin(): Plugin {
  return {
    name: 'orca-hugeicons-alias',
    enforce: 'pre',
    resolveId: (source) => (source === 'lucide-react' ? HUGEICONS_ENTRY : null)
  }
}
