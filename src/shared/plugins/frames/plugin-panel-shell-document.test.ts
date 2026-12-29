import { expect, it } from 'vitest'
import { mockEditorHost } from '../declarative/testing/testing-editor-host'

it('keeps the original merge base across failed retries and further outside edits', async () => {
  const host = mockEditorHost({ text: 'original' })
  const session = await host.orca.document.session({
    merge(base, outside, mine) {
      if (outside === 'first') {
        throw new Error('merge failed')
      }
      return [base, outside, mine].join('/')
    }
  })
  try {
    session.change('draft')
    host.conflictNext('first')
    await expect(session.flush()).rejects.toThrow('merge failed')
    await expect(session.flush()).rejects.toThrow('merge failed')
    expect(host.text).toBe('first')
    expect(session.value).toBe('draft')

    host.replace('second')
    await session.flush()
    expect(host.text).toBe('original/second/draft')

    session.change('saved')
    await session.flush()
    expect(host.text).toBe('saved')
  } finally {
    session.dispose()
    host.dispose()
  }
})
