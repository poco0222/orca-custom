import { upgradeLegacyIconMasks } from './custom-css-legacy-icons'
import { setGlassActive } from './glass-theme'
import { fetchesCustomCssResource } from '../../../shared/custom-css'

type CssRuleNode = { readonly cssText: string }
type CssRuleContainer = {
  readonly cssRules: ArrayLike<CssRuleNode>
  deleteRule(index: number): void
}

function hasStyle(rule: CssRuleNode): rule is CssRuleNode & { style: CSSStyleDeclaration } {
  return 'style' in rule && rule.style instanceof CSSStyleDeclaration
}

function isContainer(rule: CssRuleNode): rule is CssRuleNode & CssRuleContainer {
  return 'cssRules' in rule && 'deleteRule' in rule
}

/** Removes every declaration that fetches; a rule whose values CSSOM cannot expose (e.g. @property) is deleted instead. */
export function stripResourceFetches(container: CssRuleContainer): void {
  for (let index = container.cssRules.length - 1; index >= 0; index--) {
    const rule = container.cssRules[index]
    if (hasStyle(rule)) {
      // Why: CSSOM hands back longhands serialized by Chromium, not the user's spelling.
      for (const property of Array.from(rule.style)) {
        if (fetchesCustomCssResource(rule.style.getPropertyValue(property))) {
          rule.style.removeProperty(property)
        }
      }
    }
    if (isContainer(rule)) {
      stripResourceFetches(rule)
    } else if (!hasStyle(rule) && fetchesCustomCssResource(rule.cssText)) {
      container.deleteRule(index)
    }
  }
}

/** Parses with Chromium's own CSS parser: constructed sheets drop `@import` by spec, and every reference but an inline `data:` URL is removed. */
export function buildCustomCssSheet(css: string): CSSStyleSheet {
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(css)
  stripResourceFetches(sheet)
  upgradeLegacyIconMasks(sheet)
  return sheet
}

const appliedSheets = new WeakMap<Document, CSSStyleSheet>()

/** Swaps the document's custom sheet; adopted sheets cascade after every `<link>`/`<style>`, so it always wins ties. */
export function applyCustomCssSheet(doc: Document, sheet: CSSStyleSheet | null): void {
  const previous = appliedSheets.get(doc)
  const others = doc.adoptedStyleSheets.filter((existing) => existing !== previous)
  doc.adoptedStyleSheets = sheet ? [...others, sheet] : others
  if (sheet) {
    appliedSheets.set(doc, sheet)
  } else {
    appliedSheets.delete(doc)
  }
}

/** Re-check the opt-in after theme changes as well as OS accessibility changes. */
export function observeStudioPalette(
  update: (mode: 'off' | 'still' | 'motion') => void
): () => void {
  const root = document.documentElement
  const motion = matchMedia('(prefers-reduced-motion: no-preference)')
  const colors = matchMedia('(forced-colors: none) and (prefers-contrast: no-preference)')
  const sync = (): void => {
    // Read the user's palette without our own tokens feeding back into detection.
    const automatic =
      root.hasAttribute('data-studio-sheet') && root.hasAttribute('data-default-palette')
    root.removeAttribute('data-auto-iris')
    if (automatic) {
      const style = getComputedStyle(root)
      const pair = ['--primary', '--sidebar-primary']
        .map((name) => style.getPropertyValue(name).trim().toLowerCase())
        .join(' ')
      root.toggleAttribute(
        'data-auto-iris',
        pair === '#b1c3ff #4255ac' || pair === '#255bbc #315fbd'
      )
    }
    const enabled =
      colors.matches &&
      getComputedStyle(document.body).getPropertyValue('--oc-tone').trim() === 'studio'
    setGlassActive(enabled && root.matches('[data-auto-iris], [data-glass-theme]'))
    const animate = motion.matches && !root.hasAttribute('data-reduce-effects')
    update(enabled ? (animate ? 'motion' : 'still') : 'off')
  }
  const theme = new MutationObserver(sync)
  theme.observe(root, {
    attributeFilter: [
      'class',
      'style',
      'data-plugin-app-theme',
      'data-glass-theme',
      'data-default-palette',
      'data-studio-sheet',
      'data-reduce-effects',
      'data-theme-background',
      'data-window-material'
    ]
  })
  motion.addEventListener('change', sync)
  colors.addEventListener('change', sync)
  sync()
  return () => {
    theme.disconnect()
    motion.removeEventListener('change', sync)
    colors.removeEventListener('change', sync)
    setGlassActive(false)
    update('off')
  }
}
