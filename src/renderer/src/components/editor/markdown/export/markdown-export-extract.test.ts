// @vitest-environment happy-dom
import { Editor } from '@tiptap/core'
import { expect, it, vi } from 'vitest'
import { createRichMarkdownEditorCodec } from '../../rich-markdown/document/rich-markdown-source-transport'
import { encodeRawMarkdownHtmlForRichEditor } from '../../rich-markdown/raw-source/raw-markdown-html'
import { createRichMarkdownExtensions } from '../../rich-markdown/schema/rich-markdown-extensions'
import {
  createRichMarkdownSearchPlugin,
  findRichMarkdownSearchMatches,
  richMarkdownSearchPluginKey
} from '../../rich-markdown/search/rich-markdown-search'
import { getActiveMarkdownExportPayload } from './markdown-export-extract'

vi.mock('@/store/index', () => ({
  useAppStore: {
    getState: () => ({ openFiles: [{ id: 'doc', filePath: 'release.md', mode: 'edit' }] })
  }
}))

const MARKDOWN = `# Release notes

Ship the **release** and [pre**release**](https://example.com) on <kbd>release</kbd> day.

- release one

<!-- release block -->
`

const CONTROLS = `
  <div class="rich-markdown-search"><input class="rich-markdown-search-input" />SEARCH-UI</div>
  <button class="code-block-copy-btn">COPY-UI</button>
  <div data-orca-export-hide="true">HIDDEN-UI</div>`

function renderEditorDom(query: string): string {
  const codec = createRichMarkdownEditorCodec()
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: createRichMarkdownExtensions({ codec }),
    content: encodeRawMarkdownHtmlForRichEditor(MARKDOWN, codec),
    contentType: 'markdown'
  })
  try {
    editor.registerPlugin(createRichMarkdownSearchPlugin())
    const matches = findRichMarkdownSearchMatches(editor.state.doc, query)
    editor.view.dispatch(
      editor.state.tr.setMeta(richMarkdownSearchPluginKey, { activeIndex: 1, matches, query })
    )
    return editor.view.dom.innerHTML
  } finally {
    editor.destroy()
  }
}

async function exportBody(documentHtml: string): Promise<Element> {
  const root = document.createElement('div')
  root.innerHTML = `<div class="ProseMirror">${documentHtml}${CONTROLS}</div>`
  const payload = await getActiveMarkdownExportPayload({ fileId: 'doc', root })
  const printed = new DOMParser().parseFromString(payload?.html ?? '', 'text/html')
  return printed.querySelector('.orca-export-root')!
}

it('exports the same document while Find is matching its content', async () => {
  const searching = renderEditorDom('release')
  // Guard against a vacuous pass: both wrapped text and a decorated raw-HTML block must match.
  expect(searching).toContain('<span class="rich-markdown-search-match"')
  expect(searching).toContain('class="raw-markdown-html-block rich-markdown-search-match"')
  expect(searching).toContain('data-active="true"')

  const plain = await exportBody(renderEditorDom(''))
  const exported = await exportBody(searching)
  const text = exported.textContent

  expect(text).toBe(plain.textContent)
  expect(exported.querySelector('h1')?.textContent).toBe('Release notes')
  expect(exported.querySelector('p strong')?.textContent).toBe('release')
  expect(exported.querySelector('a')?.textContent).toBe('prerelease')
  expect(exported.querySelector('li')?.textContent).toBe('release one')
  expect(exported.querySelector('[data-raw-markdown-html-block]')?.textContent).toContain(
    'release block'
  )
  expect(exported.querySelector('.rich-markdown-search-match, [data-active]')).toBeNull()
  expect(text).not.toMatch(/SEARCH-UI|COPY-UI|HIDDEN-UI/)
})
