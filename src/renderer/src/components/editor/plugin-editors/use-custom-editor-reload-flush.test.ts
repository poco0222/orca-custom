// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { PluginFrameEntryState } from '../../plugins/frames/use-plugin-frame-entry'
import { useCustomEditorReloadFlush } from './use-custom-editor-reload-flush'

const ready = (revision: number): PluginFrameEntryState => ({
  status: 'ready',
  html: `<p>${revision}</p>`,
  sessionToken: null,
  revision
})

function mountReload(initial: PluginFrameEntryState) {
  const answers: ((flushed: boolean) => void)[] = []
  const flush = () => new Promise<boolean>((resolve) => answers.push(resolve))
  const view = renderHook(({ entry }) => useCustomEditorReloadFlush(entry, flush), {
    initialProps: { entry: initial }
  })
  return {
    view,
    shown: () => view.result.current.entry,
    receive: (entry: PluginFrameEntryState) => view.rerender({ entry }),
    answer: (flushed: boolean) => act(async () => answers.shift()?.(flushed))
  }
}

afterEach(cleanup)

describe('custom editor reload', () => {
  it('keeps the old frame until it hands over its edits', async () => {
    const { view, shown, receive, answer } = mountReload(ready(1))
    receive(ready(2))
    await answer(false)
    expect(shown()).toEqual(ready(1))
    expect(view.result.current.refused).toBe(true)

    act(() => void view.result.current.flush())
    await answer(true)
    expect(shown()).toEqual(ready(2))
    expect(view.result.current.refused).toBe(false)
  })

  it('keeps the old frame when the new version fails to load', async () => {
    const { shown, receive, answer } = mountReload(ready(1))
    receive({ status: 'error' })
    expect(shown()).toEqual(ready(1))
    await answer(true)
    expect(shown()).toEqual({ status: 'error' })
  })

  it('stops waiting once the old frame is gone', async () => {
    const { view, shown, receive, answer } = mountReload(ready(1))
    receive(ready(2))
    act(() => view.result.current.release())
    expect(shown()).toEqual(ready(2))
    await answer(false)
    expect(shown()).toEqual(ready(2))
    expect(view.result.current.refused).toBe(false)
  })
})
