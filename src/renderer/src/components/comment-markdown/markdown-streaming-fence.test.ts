import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import { expect, it } from 'vitest'
import {
  repairStreamingBlock,
  splitMarkdownTopLevelBlocks,
  type MarkdownBlockSplit
} from './markdown-top-level-blocks'

const parser = unified().use(remarkParse).use(remarkGfm)
const parse = (source: string) => parser.parse(source)
const split = (source: string, previous: MarkdownBlockSplit | null) =>
  splitMarkdownTopLevelBlocks(source, previous, false, parse)

const REPLIES = [
  'Intro\n\n```js\nconst a = `x` + ``;\n\nrun(`y`) \n```\n\nAfter `code`\n',
  '```\n``\n` ``\n  ```\nAfter\n',
  '~~~sh\necho ~ ~~ `pwd` ```\n~~~\n\nAfter\n',
  '````md\n```js\na `b`\n```\n````\nAfter\n'
]

it('streams code with inline markers to the same blocks as a fresh parse, at every append size', () => {
  for (const reply of REPLIES) {
    for (let step = 1; step <= 5; step++) {
      let previous: MarkdownBlockSplit | null = null
      for (let end = step; end < reply.length + step; end += step) {
        const source = reply.slice(0, end)
        previous = split(source, previous)
        const view = ({ blocks }: MarkdownBlockSplit) =>
          blocks.map(({ start, line, text, tree }) => ({ start, line, text, tree }))
        expect(view(previous), JSON.stringify(source)).toEqual(view(split(source, null)))
      }
    }
  }
})

it('extends open code holding inline backticks without parsing again', () => {
  const source = 'Intro\n\n```js\nconst a = `x`'
  const previous = split(source, split('Intro\n\n```js\n', null))
  let parses = 0
  splitMarkdownTopLevelBlocks(`${source} + \`y\``, previous, false, (text) => {
    parses++
    return parse(text)
  })
  expect(parses).toBe(0)
})

it('repairs open code after one trailing space is trimmed to the same code as a fresh parse', () => {
  for (const text of ['```js\nconst a =', '```js\na\n ', '```js\n', '~~~\n`x`']) {
    const source = `${text} `
    const block = split(source, null).blocks[0]
    const repaired = repairStreamingBlock(block, source, text, () => {
      throw new Error('parsed again')
    })
    expect(repaired?.children, JSON.stringify(text)).toEqual(parse(text).children)
  }
})
