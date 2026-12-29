import { describe, expect, it } from 'vitest'
import { CUSTOM_EDITOR_DOCUMENT_MAX_BYTES } from '../../../../../shared/plugins/frames/plugin-custom-editor-bridge'
import { isPluginJsonObject } from '../../../../../shared/plugins/manifest/plugin-json-object'
import type { PluginFrameWindow } from '../../plugins/frames/plugin-frame-host-lanes'
import { createCustomEditorHost } from './plugin-custom-editor-host'

const FLUSH_TIMEOUT_MS = 20

function mountedEditor() {
  const doc = { text: 'saved', readOnly: false }
  const flushIds: number[] = []
  let frameWindow: PluginFrameWindow | null = {
    postMessage: (message) => {
      if (isPluginJsonObject(message) && message.method === 'editor.flush') {
        flushIds.push(Number(message.id))
      }
    }
  }
  const host = createCustomEditorHost({
    getFrameWindow: () => frameWindow,
    getDocument: () => doc,
    onEdit: (text) => {
      doc.text = text
    },
    flushTimeoutMs: FLUSH_TIMEOUT_MS
  })
  host.channel.onReady()
  return {
    doc,
    host,
    edit: (text: string, baseVersion = 1) =>
      host.channel.claim({
        orca: 1,
        kind: 'req',
        id: 1,
        method: 'editor.applyEdit',
        params: { baseVersion, content: { kind: 'text', text } }
      }),
    answerFlush: () => {
      const id = flushIds.at(-1)
      if (id === undefined) {
        throw new Error('The frame was never asked to flush.')
      }
      host.channel.onResponse({ orca: 1, kind: 'res', id, result: null })
    },
    removeWindow: () => {
      frameWindow = null
    }
  }
}

describe('custom editor flush', () => {
  it('fails a waiting flush when the frame goes away before answering', async () => {
    const { host } = mountedEditor()
    const flushed = host.flush()
    host.reset()
    await expect(flushed).resolves.toBe(false)
    // The replacement frame owes nothing, so the tab can be saved again.
    await expect(host.flush()).resolves.toBe(true)
  })

  it('fails a waiting flush when the frame goes away after a refused edit', async () => {
    const { host, edit, doc } = mountedEditor()
    edit('x'.repeat(CUSTOM_EDITOR_DOCUMENT_MAX_BYTES + 1))
    const flushed = host.flush()
    host.reset()
    await expect(flushed).resolves.toBe(false)
    expect(doc.text).toBe('saved')
  })

  it('fails a flush while the frame that took the document has no window', async () => {
    const { host, removeWindow } = mountedEditor()
    removeWindow()
    await expect(host.flush()).resolves.toBe(false)
  })

  it('lets a silent frame be asked again and keeps the edit it then hands over', async () => {
    const { host, edit, answerFlush, doc } = mountedEditor()
    await expect(host.flush()).resolves.toBe(false)
    const retried = host.flush()
    edit('typed')
    answerFlush()
    await expect(retried).resolves.toBe(true)
    expect(doc.text).toBe('typed')
  })
})
