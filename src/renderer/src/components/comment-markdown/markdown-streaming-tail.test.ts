import type { Nodes } from 'mdast'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import { expect, it } from 'vitest'
import { closeStreamingMarkup, streamingTailEnd } from './markdown-streaming-tail'
import { repairStreamingBlock, splitMarkdownTopLevelBlocks } from './markdown-top-level-blocks'

const parser = unified().use(remarkParse).use(remarkGfm)
const parse = (source: string) => parser.parse(source)
const readable = (source: string) => source.slice(0, streamingTailEnd(source, undefined, parse))
const drawn = (source: string) => closeStreamingMarkup(readable(source), true, undefined, parse)

function plainText(node: Nodes): string {
  if ('value' in node) {
    return node.value
  }
  return 'children' in node ? node.children.map(plainText).join('\n') : ''
}

it('never draws a formatting mark at any cut of a reply that formats every one', () => {
  const reply =
    '用 `total` 和 **bold *nested* text**，(**x**) “`y`”\n\n' +
    'This is *important*. Next **是**/**否**，**src/**. *(x)*. ***z***/w\n\n' +
    '- **one** `a`\n  - `two` ~~gone~~\n  1. *three*\n\n> **q** `r`\n> - `s`\n\n' +
    '## `t` **u**\n\n``v``\n\n```ts\nconst a = 1\n```\n\n- x\n  ```sh\n  ls\n  ```\n\n~~~\nb\n~~~\n'
  for (let end = 1; end <= reply.length; end++) {
    const source = reply.slice(0, end)
    expect(plainText(parse(drawn(source))), JSON.stringify(source)).not.toMatch(/[*_~`]/)
  }
})

it('holds back only the end of the last line, and nothing once the next characters settle it', () => {
  for (const literal of [
    '5 * 3',
    '2*3',
    'snake_',
    'snake_case',
    '好的~',
    '1~2',
    String.raw`\*`,
    String.raw`\\`,
    '`a*',
    '`src/**',
    '    ``',
    '```js\na ``',
    '```js\na\n``b',
    '```js\na\n  b',
    '```js\na\n    ',
    '```js\na\n    `',
    '```js\na\n\t',
    '~~~\na\n``',
    '````\n```\n',
    'a\n---'
  ]) {
    expect(readable(literal)).toBe(literal)
  }
  expect(readable('````md\n```js\na\n```')).toBe('````md\n```js\na\n')
  expect(readable(String.raw`\**`)).toBe(String.raw`\*`)
  expect(readable('- a\n- **')).toBe('- a\n- ')
  expect(readable('- a\n  - **')).toBe('- a\n')
})

it('adds no star to a path pattern', () => {
  for (const pattern of [
    '看 src/*.ts 和',
    'a/**/*.ts',
    '**/*.ts',
    '*.ts',
    'test*.ts 和',
    String.raw`\*.ts`
  ]) {
    expect(drawn(pattern)).toBe(pattern)
  }
  expect(drawn('**/help')).toBe('**/help**')
  expect(drawn('**看 src/*.ts')).toBe('**看 src/*.ts**')
  expect(plainText(parse(drawn('**看 src/*.ts*')))).toBe('看 src/*.ts')
  expect(drawn('*.ts, `a/*.t')).toBe('*.ts, `a/*.t`')
})

it('hides a partial closing fence without parsing the code again', () => {
  const source = '```js\nconst a = `x`\n\n``'
  const block = splitMarkdownTopLevelBlocks(source, null, false, parse).blocks[0]
  const text = source.slice(0, streamingTailEnd(source, block.tree, parse))
  const repaired = repairStreamingBlock(block, source, text, () => {
    throw new Error('parsed again')
  })
  expect(text).toBe('```js\nconst a = `x`\n\n')
  expect(repaired?.children).toEqual(parse(text).children)
})

it('never takes back a line of code while its closing fence arrives', () => {
  const code = (node: Nodes): string | undefined =>
    node.type === 'code'
      ? node.value
      : 'children' in node
        ? node.children.map(code).findLast((value) => value !== undefined)
        : undefined
  for (const [first, rest] of [
    ['', ''],
    ['- x\n  ', '  '],
    ['> ', '> ']
  ]) {
    for (const indent of ['', ' ', '  ', '   ']) {
      const body = ['```js', 'a', '    `b`', '', '  c', `${indent}\`\`\``].join(`\n${rest}`)
      const reply = `${first}${body}\n`
      let shown = ''
      for (let end = 1; end <= reply.length; end++) {
        const value = code(parse(drawn(reply.slice(0, end)))) ?? ''
        expect(value.startsWith(shown), JSON.stringify(reply.slice(0, end))).toBe(true)
        shown = value
      }
      expect(shown).toBe('a\n    `b`\n\n  c')
    }
  }
})
