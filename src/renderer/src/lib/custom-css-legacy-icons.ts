type RuleNode = {
  readonly cssText: string
  readonly selectorText?: string
  readonly style?: Pick<
    CSSStyleDeclaration,
    'getPropertyValue' | 'getPropertyPriority' | 'setProperty'
  >
  readonly cssRules?: ArrayLike<RuleNode>
}

// Why: adopted sheets win every tie, so glyphs a palette file copied from the app pin the old icons.
const LEGACY_ICONS = [
  {
    owner: '[data-native-chat-turn-status="active"]::before',
    from: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20' fill='none' stroke='black' stroke-width='1.5' stroke-linecap='round'%3E%3Ccircle cx='10' cy='10' r='7.7'/%3E%3Cpath d='M10 5.6v4.6l3 1.7'/%3E%3C/svg%3E",
    to: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='12' cy='12' r='10'/%3E%3Cpath d='M12 8v4l2 2'/%3E%3C/svg%3E"
  },
  {
    owner: '[data-native-chat-code-block] [data-code-language]::before',
    from: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20' fill='none' stroke='black' stroke-width='1.9' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m5 6-4 4 4 4m10-8 4 4-4 4M12 3 8 17'/%3E%3C/svg%3E",
    to: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M15 4L9 20m-3-4s-4-2.946-4-4s4-4 4-4m12 0s4 2.946 4 4s-4 4-4 4'/%3E%3C/svg%3E"
  }
]

/** Moves the two known copied masks to today's icons; any other selector, glyph or property is the user's and stays. */
export function upgradeLegacyIconMasks(
  container: { readonly cssRules: ArrayLike<RuleNode> },
  parent = ''
): void {
  for (const rule of Array.from(container.cssRules)) {
    const own = rule.selectorText
    // Only the end is compared, so resolving the last `&` is enough.
    const nest = own?.lastIndexOf('&') ?? -1
    const selector =
      own === undefined ? parent : `${parent}${nest < 0 ? ' ' : ''}${own.slice(nest + 1)}`
    const mask = rule.style?.getPropertyValue('mask-image')
    if (mask && own && !own.includes(',')) {
      const icon = LEGACY_ICONS.find(
        ({ owner, from }) => selector.endsWith(owner) && mask === `url("${from}")`
      )
      if (icon) {
        const priority = rule.style?.getPropertyPriority('mask-image')
        rule.style?.setProperty('mask-image', `url("${icon.to}")`, priority)
      }
    }
    if (rule.cssRules?.length) {
      upgradeLegacyIconMasks({ cssRules: rule.cssRules }, selector)
    }
  }
}
