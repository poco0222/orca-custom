import {
  createElement,
  forwardRef,
  type ForwardRefExoticComponent,
  type ReactElement,
  type RefAttributes,
  type SVGProps
} from 'react'

export type LucideProps = RefAttributes<SVGSVGElement> &
  Partial<SVGProps<SVGSVGElement>> & {
    size?: string | number
    absoluteStrokeWidth?: boolean
  }

export type LucideIcon = ForwardRefExoticComponent<
  Omit<LucideProps, 'ref'> & RefAttributes<SVGSVGElement>
>

/** A bare string is a path's `d`; `g` nests its own outline. */
type OutlineNode =
  | string
  | [tag: 'path' | 'circle' | 'ellipse', attributes: SVGProps<SVGElement>]
  | [tag: 'g', attributes: SVGProps<SVGElement>, children: Outline]
export type Outline = readonly OutlineNode[]

const SIZE_CLASS = /(?:^|\s)(?:size|[hw])-(?:\[([\d.]+)px\]|([\d.]+))(?=\s|$)/g

/** Hugeicons draws at 1.5 on 24px, too faint when small; aim for a rendered line near 1-1.2px. */
function defaultStrokeWidth(size: string | number | undefined, className: string): number {
  let pixels = Number(size) || 0
  for (const [, exact, step] of className.matchAll(SIZE_CLASS)) {
    pixels = exact ? Number(exact) : Number(step) * 4
  }
  // Unsized icons get 16px from Button and menus.
  pixels ||= 16
  if (pixels < 15) {
    return 2
  }
  if (pixels <= 16) {
    return 1.75
  }
  return pixels <= 20 ? 1.6 : 1.5
}

function isLabelled(props: object): boolean {
  return Object.keys(props).some(
    (name) => name.startsWith('aria-') || name === 'role' || name === 'title'
  )
}

function renderOutline(outline: Outline): ReactElement[] {
  return outline.map((node, key) => {
    if (typeof node === 'string') {
      return createElement('path', { key, d: node })
    }
    const [tag, attributes, children] = node
    return createElement(tag, { key, ...attributes }, children && renderOutline(children))
  })
}

/** Drop-in for lucide-react's factory: `name` keeps the `lucide-*` classes that CSS and tests select. */
export function createHugeicon(name: string, outline: Outline): LucideIcon {
  // `trash-2` also carries `lucide-trash2`, as lucide-react emits it.
  const classes = [...new Set([`lucide-${name.replace(/-(?=\d)/g, '')}`, `lucide-${name}`])]
  const baseClass = ['lucide', ...classes].join(' ')
  let shapes: ReactElement[] | undefined
  const Icon = forwardRef<SVGSVGElement, Omit<LucideProps, 'ref'>>(
    (
      {
        color = 'currentColor',
        size,
        strokeWidth,
        absoluteStrokeWidth,
        className = '',
        children,
        ...rest
      },
      ref
    ) =>
      createElement(
        'svg',
        {
          ref,
          xmlns: 'http://www.w3.org/2000/svg',
          width: size ?? 24,
          height: size ?? 24,
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: color,
          strokeWidth: absoluteStrokeWidth
            ? (Number(strokeWidth ?? 2) * 24) / Number(size ?? 24)
            : (strokeWidth ?? defaultStrokeWidth(size, className)),
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          className: className.trim() ? `${baseClass} ${className.trim()}` : baseClass,
          ...(!children && !isLabelled(rest) && { 'aria-hidden': 'true' as const }),
          ...rest
        },
        (shapes ??= renderOutline(outline)),
        children
      )
  )
  Icon.displayName = name.replace(/(?:^|-)(\w)/g, (_, letter: string) => letter.toUpperCase())
  return Icon
}
