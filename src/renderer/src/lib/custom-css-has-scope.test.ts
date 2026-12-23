import { describe, expect, it } from 'vitest'
import { scopeHasDescendants } from './custom-css-has-scope'

const flat = (css: string): string =>
  css
    .replace(/\s+/g, ' ')
    .replace(/ ?([{};]) ?/g, '$1')
    .trim()

describe('scopeHasDescendants', () => {
  it('moves descendants behind an inherited flag at equal specificity and in source order', () => {
    const css =
      '.a:has(> .b #c) { color: red; svg { width: 1px } &:hover { top: 0; i { left: 0 } } > p { margin: 0 } }'
    const met = '.a:not(#data-has-scope-never[data-has-scope-never])'
    expect(flat(scopeHasDescendants(css))).toBe(
      [
        `${met}{--has-scope-1:0}`,
        '.a:has(> .b #c){--has-scope-1:1}',
        '.a:has(> .b #c){color: red;}',
        `@container style(--has-scope-1:1){${met}{svg{width: 1px;}}}`,
        '.a:has(> .b #c){&:hover{top: 0;}}',
        `@container style(--has-scope-1:1){${met}{&:hover{i{left: 0;}}> p{margin: 0;}}}`
      ].join('')
    )
  })

  it('keeps a negated :has() satisfiable', () => {
    expect(scopeHasDescendants('.a:not(:has(> .b)) { i { top: 0 } }')).toContain(
      '@container style(--has-scope-1:1){.a:not(:is([data-has-scope-never])){'
    )
  })

  it('does not split inside strings, comments or raw url() text', () => {
    const kid = 'i { background: url(data:image/svg+xml;a{b}); content: "};{" /* } */; }'
    const out = scopeHasDescendants(`.a:has([x="){"]) { ${kid} }`)
    expect(out).toContain('--has-scope-1')
    expect(out).toContain('url(data:image/svg+xml;a{b});')
    expect(out).toContain('content: "};{" /* } */;')
  })

  it.each([
    '',
    '.a { i { top: 0 } }',
    '.a:has(.b) { color: red }',
    '.a:has(.b)::after { top: 0; }',
    '.a:has(.b) { & + i { top: 0 } :root.light & { top: 0 } }',
    '.a:has(.b) { i { top: 0 }',
    '.a:has(.b) { i { content: "x } }',
    '.a:has(.b) { i { top: 0 } } }'
  ])('returns %j unchanged', (css) => {
    expect(scopeHasDescendants(css)).toBe(css)
  })
})
