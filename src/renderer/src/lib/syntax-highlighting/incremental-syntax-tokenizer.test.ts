import { expect, it, vi } from 'vitest'
import { createIncrementalSyntaxTokenizer } from './incremental-syntax-tokenizer'
import { loadedSyntaxHighlighter, loadSyntaxLanguage } from './syntax-highlighter'

const UNBOUNDED = Number.POSITIVE_INFINITY
const FINISHED = Array.from({ length: 40 }, (_, i) => `const row${i} = "value ${i}"`).join('\n')

it('keeps the unchanged colored lines after its grammar state is released, and ends as a fresh parse would', async () => {
  expect(await loadSyntaxLanguage('typescript')).toBe('ready')
  const highlight = loadedSyntaxHighlighter('typescript')!
  const spied = vi.fn(highlight)
  const tokenize = createIncrementalSyntaxTokenizer(spied, 'dark')
  const rendered = tokenize(FINISHED, UNBOUNDED)
  tokenize.releaseState(FINISHED, rendered)

  spied.mockClear()
  expect(tokenize(FINISHED, 0)).toEqual(rendered)
  expect(spied).not.toHaveBeenCalled()

  // The edit opens a comment on line 21, so every later line must change color.
  const edited = FINISHED.replace('const row20', '/* const row20')
  const partial = tokenize(edited, 0)
  expect(partial.highlightedLength).toBe(edited.indexOf('/*'))
  expect(partial.lines).toEqual(rendered.lines.slice(0, 20))

  const fresh = createIncrementalSyntaxTokenizer(highlight, 'dark')
  expect(tokenize(edited, UNBOUNDED)).toEqual(fresh(edited, UNBOUNDED))
  tokenize.dispose()
  fresh.dispose()
})
