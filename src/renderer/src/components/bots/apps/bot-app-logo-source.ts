// Which logo a tool or app is drawn with, wherever tools and apps are listed: a brand Add to <bot> draws,
// else none (the caller's generic icon).
import { hasBotAppBrand } from './BotAppBrandLogo'

const normalize = (value: string): string => value.toLowerCase().replace(/[^a-z0-9]/g, '')

/** The words of a URL's host, most specific first: mcp.figma.com → mcp, figma. */
function hostWords(detail: string | undefined): string[] {
  if (!detail || !/^https?:\/\//i.test(detail)) {
    return []
  }
  try {
    return new URL(detail).hostname.split('.').slice(0, -1)
  } catch {
    return []
  }
}

/**
 * A tool's brand id by its name ("sentry", "Figma"), then by its server's host. Null when no logo is known, so the caller draws its generic icon.
 */
export function botAppLogoSource(name: string, detail?: string): string | null {
  for (const word of [name, ...hostWords(detail)]) {
    const id = normalize(word)
    if (id && hasBotAppBrand(id)) {
      return id
    }
  }
  return null
}
