// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { clipboardEventCopiedFilePaths } from './native-chat-clipboard-payload'

afterEach(() => vi.unstubAllGlobals())

type CopiedCase = [text: string, paths: string[]]

function copiedPaths(text: string, paths: string[], userAgent = 'Macintosh'): string[] {
  const clipboardData = new DataTransfer()
  clipboardData.setData('text/plain', text)
  const pathByFile = new Map<File, string>()
  for (const path of paths) {
    const file = new File(['x'], path.slice(path.lastIndexOf('/') + 1))
    pathByFile.set(file, path)
    clipboardData.items.add(file)
  }
  expect(clipboardData.files).toHaveLength(paths.length)
  vi.stubGlobal('navigator', { userAgent })
  vi.stubGlobal('api', { fs: { getPathForFile: (file: File) => pathByFile.get(file) ?? '' } })
  return clipboardEventCopiedFilePaths({
    clipboardData,
    preventDefault: () => {},
    defaultPrevented: false
  })
}

it('attaches Finder images whose labels hide the extension or compose accents', () => {
  const cases: CopiedCase[] = [
    ['Screenshot 1', ['/d/Screenshot 1.png']],
    ['caf\u00e9', ['/d/cafe\u0301.heic']],
    // `a.png` labels a.png.png once its own extension is hidden; `a` then labels a.png.
    ['a.png\ra', ['/d/a.png.png', '/d/a.png']],
    ['shot\nnotes.txt', ['/d/shot.png', '/d/notes.txt']]
  ]
  for (const [text, paths] of cases) {
    expect(copiedPaths(text, paths), JSON.stringify(text)).toEqual(paths)
  }
})

it('keeps text that does not name every copied file as prompt text', () => {
  const cases: CopiedCase[] = [
    ['notes', ['/d/notes.txt']],
    ['Look at this', ['/d/shot.png']],
    ['shot\nshot', ['/d/shot.png', '/d/other.png']],
    ['shot\nextra', ['/d/shot.png']]
  ]
  for (const [text, paths] of cases) {
    expect(copiedPaths(text, paths), JSON.stringify(text)).toEqual([])
  }
  expect(copiedPaths('shot', ['/d/shot.png'], 'X11; Linux x86_64')).toEqual([])
})
