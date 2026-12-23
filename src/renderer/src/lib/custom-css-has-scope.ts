/*
 * Why: Blink merges the invalidation of every `:has()` left of a styled element into one list, so any watched
 * change rechecks every descendant type those rules name. `S:has(x) { own; .kid {…} }` becomes
 *   S:not(never) { --flag: 0 }  S:has(x) { --flag: 1 }  S:has(x) { own }
 *   @container style(--flag: 1) { S:not(never) { .kid {…} } }
 * `:not(never)` always matches and weighs what the `:has()` weighed, so specificity and order are kept.
 * A kid follows its nearest S, so nested S elements can differ: only run this on text whose look was compared.
 */

const NEVER = 'data-has-scope-never'
const FLAG = '--has-scope-'
const CONDITIONAL = /^@(media|supports|container|layer|scope)\b/

type Weight = [ids: number, classes: number, types: number]
type CssNode = { text: string } | { prelude: string; body: string }
type Run = { kids: boolean; css: string }

/** Index just past the string, comment, escape or bracket group starting at `start`; one further for anything else. */
function skip(css: string, start: number): number {
  const char = css[start]
  let index = start + 1
  if (char === '\\') {
    return start + 2
  }
  if (char === '/' && css[index] === '*') {
    const end = css.indexOf('*/', start + 2)
    if (end === -1) {
      throw new Error('unclosed comment')
    }
    return end + 2
  }
  if (char === '"' || char === "'") {
    while (css[index] !== char) {
      if (index >= css.length) {
        throw new Error('unclosed string')
      }
      index += css[index] === '\\' ? 2 : 1
    }
    return index + 1
  }
  if (char !== '(' && char !== '[') {
    return index
  }
  const close = char === '(' ? ')' : ']'
  // An unquoted url() holds raw text, not tokens.
  const raw =
    char === '(' &&
    /(^|[^\w-])url$/i.test(css.slice(Math.max(0, start - 4), start)) &&
    !/^\(\s*["']/.test(css.slice(start, start + 40))
  while (css[index] !== close) {
    if (index >= css.length) {
      throw new Error(`unclosed ${char}`)
    }
    index = raw ? index + 1 : skip(css, index)
  }
  return index + 1
}

function stripComments(css: string): string {
  let out = ''
  for (let index = 0; index < css.length;) {
    const end = skip(css, index)
    if (!css.startsWith('/*', index)) {
      const group = css[index] === '(' || css[index] === '['
      out += group ? css[index] + stripComments(css.slice(index + 1, end)) : css.slice(index, end)
    }
    index = end
  }
  return out
}

/** Index of the `}` closing the block whose `{` is at `open`. */
function blockEnd(css: string, open: number): number {
  let depth = 1
  for (let index = open + 1; index < css.length;) {
    if (css[index] === '{') {
      depth++
    } else if (css[index] === '}' && --depth === 0) {
      return index
    }
    index = css[index] === '{' || css[index] === '}' ? index + 1 : skip(css, index)
  }
  throw new Error('unclosed {')
}

function parse(css: string): CssNode[] {
  const nodes: CssNode[] = []
  let from = 0
  for (let index = 0; index < css.length;) {
    if (css[index] === '}') {
      throw new Error('unexpected }')
    }
    if (css[index] === ';') {
      index++
      nodes.push({ text: css.slice(from, index) })
      from = index
    } else if (css[index] === '{') {
      const end = blockEnd(css, index)
      nodes.push({
        prelude: stripComments(css.slice(from, index)).trim(),
        body: css.slice(index + 1, end)
      })
      index = end + 1
      from = index
    } else {
      index = skip(css, index)
    }
  }
  if (stripComments(css.slice(from)).trim()) {
    nodes.push({ text: `${css.slice(from)};` })
  }
  return nodes
}

function splitList(selector: string): string[] {
  const parts: string[] = []
  let from = 0
  for (let index = 0; index < selector.length;) {
    if (selector[index] === ',') {
      parts.push(selector.slice(from, index))
      from = index + 1
    }
    index = skip(selector, index)
  }
  return [...parts, selector.slice(from)]
}

function heaviest(selectors: string): Weight {
  return splitList(selectors)
    .map(weigh)
    .reduce((a, b) => ((a[0] - b[0] || a[1] - b[1] || a[2] - b[2]) >= 0 ? a : b))
}

/** Specificity of one selector. Throws on what it does not know, so the rule is left alone. */
function weigh(selector: string): Weight {
  const weight: Weight = [0, 0, 0]
  for (let index = 0; index < selector.length;) {
    if (/[\s>+~*]/.test(selector[index])) {
      index++
      continue
    }
    if (selector[index] === '[') {
      weight[1]++
      index = skip(selector, index)
      continue
    }
    const name = /^(::?|[#.])?((?:\\.|[\w-]|[\u0080-\uffff])+)/.exec(selector.slice(index))
    if (!name) {
      throw new Error('unknown selector')
    }
    const [whole, kind, word] = name
    index += whole.length
    let args = ''
    if (selector[index] === '(') {
      const end = skip(selector, index)
      args = selector.slice(index + 1, end - 1)
      index = end
    }
    if (kind === '#') {
      weight[0]++
    } else if (kind === '.') {
      weight[1]++
    } else if (!kind) {
      weight[2]++
    } else if (kind === '::' || (/^nth-(last-)?child$/.test(word) && /\sof\s/.test(args))) {
      throw new Error('unsupported pseudo')
    } else if (/^(is|not|has)$/.test(word)) {
      const inner = heaviest(args)
      weight[0] += inner[0]
      weight[1] += inner[1]
      weight[2] += inner[2]
    } else if (word !== 'where') {
      weight[1]++
    }
  }
  return weight
}

/** A selector that matches nothing at the given weight. */
function never([ids, classes, types]: Weight): string {
  const names = Array.from({ length: types }, () => 'has-scope-never').join(' ')
  return `${names}${`#${NEVER}`.repeat(ids)}${`[${NEVER}]`.repeat(classes)}` || ':not(*)'
}

/** The selector with every `:has()` taken as met (unmet inside a `:not()`), at the same weight. */
function assume(selector: string, met = true): string {
  let out = ''
  for (let index = 0; index < selector.length;) {
    const pseudo = /^:(has|not|is|where)(?=\()/.exec(selector.slice(index, index + 7))
    if (!pseudo) {
      const end = skip(selector, index)
      out += selector.slice(index, end)
      index = end
      continue
    }
    const open = index + pseudo[0].length
    const end = skip(selector, open)
    const args = selector.slice(open + 1, end - 1)
    out +=
      pseudo[1] === 'has'
        ? `:${met ? 'not' : 'is'}(${never(heaviest(args))})`
        : `${pseudo[0]}(${assume(args, pseudo[1] === 'not' ? !met : met)})`
    index = end
  }
  return out
}

function hasHas(css: string): boolean {
  return css.includes(':has(')
}

/** 'self' styles the outer rule's own element, 'kids' only elements inside it, 'other' anything else. */
function aim(selectors: string): 'self' | 'kids' | 'other' {
  const aims = splitList(selectors).map((part) => {
    const selector = part.trim()
    const own = selector.startsWith('&')
    let index = own ? 1 : 0
    if (selector.includes('&', index)) {
      return 'other'
    }
    if (!own) {
      return /^[+~]/.test(selector) ? 'other' : 'kids'
    }
    while (index < selector.length && !/[\s>+~]/.test(selector[index])) {
      index = skip(selector, index)
    }
    if (index >= selector.length) {
      return 'self'
    }
    return /^\s*[+~]/.test(selector.slice(index)) ? 'other' : 'kids'
  })
  return aims.every((value) => value === aims[0]) ? aims[0] : 'other'
}

/** The body cut into runs for the element itself and runs for what is inside it, in the original order. */
function splitRuns(body: string): Run[] {
  const runs: Run[] = []
  const add = (kids: boolean, css: string): void => {
    const last = runs.at(-1)
    if (last?.kids === kids) {
      last.css += css
    } else {
      runs.push({ kids, css })
    }
  }
  for (const node of parse(body)) {
    if ('text' in node) {
      add(false, node.text)
      continue
    }
    const target = node.prelude.startsWith('@') ? null : aim(node.prelude)
    if (target === 'self' || /^@(media|supports|container)\b/.test(node.prelude)) {
      for (const run of splitRuns(node.body)) {
        add(run.kids, `${node.prelude}{${run.css}}`)
      }
    } else {
      add(target === 'kids', `${node.prelude}{${node.body}}`)
    }
  }
  return runs
}

function rewriteRule(prelude: string, body: string, counter: { count: number }): string {
  const plain = `${prelude}{${body}}`
  if (!hasHas(prelude) || /::|:(before|after)\b/.test(prelude)) {
    return plain
  }
  const runs = splitRuns(body)
  if (!runs.some((run) => run.kids)) {
    return plain
  }
  let met: string
  try {
    met = assume(prelude)
  } catch {
    return plain
  }
  const flag = `${FLAG}${++counter.count}`
  const parts = runs.map((run) =>
    run.kids ? `@container style(${flag}:1){${met}{${run.css}}}` : `${prelude}{${run.css}}`
  )
  return `${met}{${flag}:0}${prelude}{${flag}:1}${parts.join('')}`
}

function rewrite(css: string, counter: { count: number }): string {
  return parse(css)
    .map((node) => {
      if ('text' in node) {
        return node.text
      }
      const { prelude, body } = node
      if (!prelude.startsWith('@')) {
        return rewriteRule(prelude, rewrite(body, counter), counter)
      }
      return `${prelude}{${CONDITIONAL.test(prelude) ? rewrite(body, counter) : body}}`
    })
    .join('\n')
}

/** Moves descendants out of `:has()` rules; text with nothing to move, or that cannot be read, comes back unchanged. */
export function scopeHasDescendants(css: string): string {
  if (!hasHas(css) || css.includes(FLAG)) {
    return css
  }
  try {
    const counter = { count: 0 }
    const out = rewrite(css, counter)
    return counter.count > 0 ? out : css
  } catch {
    return css
  }
}
