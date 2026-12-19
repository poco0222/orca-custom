// Logo bitmaps and turning centres for logo-motion.ts (from the V10 draft's logo-motion.js).

export type Bitmaps = { alpha: string; colour: string }

/** Turning centre per agent: the alpha centroid of its mark. */
export const origins = new Map<string, string>()
/** Device-size bitmaps per PNG ('src@size'): ready, or being made. */
export const fields = new Map<string, Bitmaps | Promise<void>>()
const sources = new Map<string, Promise<HTMLImageElement>>()

// Alpha centroid of the mark: the turning centre (exact for symmetric marks, the visual centre for Claude).
export function measureOrigin(agent: string, el: Element): void {
  if (origins.has(agent)) {
    return
  }
  origins.set(agent, '50% 50%')
  if (el.tagName.toLowerCase() !== 'svg') {
    return
  }
  const n = 96
  const svg = el.cloneNode(true)
  if (!(svg instanceof SVGElement)) {
    return
  }
  svg.setAttribute('width', String(n))
  svg.setAttribute('height', String(n))
  if (!svg.getAttribute('fill') || svg.getAttribute('fill') === 'currentColor') {
    svg.setAttribute('color', '#000')
  }
  const img = new Image()
  img.onload = () => {
    const c = document.createElement('canvas')
    c.width = c.height = n
    const g = c.getContext('2d')
    if (!g) {
      return
    }
    g.drawImage(img, 0, 0, n, n)
    const d = g.getImageData(0, 0, n, n).data
    let sx = 0
    let sy = 0
    let sa = 0
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const a = d[(y * n + x) * 4 + 3]
        sx += (x + 0.5) * a
        sy += (y + 0.5) * a
        sa += a
      }
    }
    if (sa) {
      origins.set(
        agent,
        `${((sx / sa / n) * 100).toFixed(2)}% ${((sy / sa / n) * 100).toFixed(2)}%`
      )
    }
  }
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`
}

function source(src: string): Promise<HTMLImageElement> {
  let found = sources.get(src)
  if (!found) {
    found = (async () => {
      const img = new Image()
      img.src = src
      await img.decode()
      return img
    })()
    sources.set(src, found)
  }
  return found
}

/** Draw a bitmap down to the device size in one high-quality step (closest to the browser's own <img> scaling). */
function down(from: CanvasImageSource, size: number): string {
  const c = document.createElement('canvas')
  c.width = c.height = size
  const g = c.getContext('2d')
  if (g) {
    g.imageSmoothingQuality = 'high'
    g.drawImage(from, 0, 0, size, size)
  }
  return c.toDataURL()
}

// PNG marks are drawn from two bitmaps made at the logo's device-pixel size (so at 0° they map 1:1, like the <img>):
// the alpha (the mask that turns) and the colours made opaque and grown outward (the field that stays still).
// mask(alpha) x field == the PNG as the page draws it.
export function bitmaps(src: string, size: number): Bitmaps | null {
  const key = `${src}@${size}`
  const have = fields.get(key)
  if (have && !(have instanceof Promise)) {
    return have
  }
  if (!have) {
    fields.set(
      key,
      source(src)
        .then((img) => {
          const n = img.naturalWidth || 64
          const big = document.createElement('canvas')
          big.width = big.height = n
          const g = big.getContext('2d')
          if (!g) {
            throw new Error('no 2d context')
          }
          g.drawImage(img, 0, 0, n, n)
          const im = g.getImageData(0, 0, n, n)
          const d = im.data
          const filled = new Uint8Array(n * n)
          for (let i = 0; i < n * n; i++) {
            if (d[i * 4 + 3] >= 40) {
              filled[i] = 1
              d[i * 4 + 3] = 255
            }
          }
          const around: [number, number][] = [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1]
          ]
          for (let pass = 0; pass < 8; pass++) {
            const next = filled.slice()
            for (let y = 0; y < n; y++) {
              for (let x = 0; x < n; x++) {
                const i = y * n + x
                if (filled[i]) {
                  continue
                }
                let r = 0
                let gg = 0
                let b = 0
                let m = 0
                for (const [dx, dy] of around) {
                  const j = (y + dy) * n + (x + dx)
                  if (x + dx < 0 || x + dx >= n || y + dy < 0 || y + dy >= n || !filled[j]) {
                    continue
                  }
                  r += d[j * 4]
                  gg += d[j * 4 + 1]
                  b += d[j * 4 + 2]
                  m++
                }
                if (m) {
                  d[i * 4] = r / m
                  d[i * 4 + 1] = gg / m
                  d[i * 4 + 2] = b / m
                  d[i * 4 + 3] = 255
                  next[i] = 1
                }
              }
            }
            filled.set(next)
          }
          g.putImageData(im, 0, 0)
          fields.set(key, { alpha: down(img, size), colour: down(big, size) })
        })
        .catch(() => {
          fields.set(key, { alpha: src, colour: src })
        })
    )
  }
  return null
}

/** Build a mark's turn bitmaps up front, at the size its turn will ask for, so the first turn never re-sharpens. */
export function warmLogo(mark: HTMLImageElement): void {
  const src = mark.currentSrc || mark.src
  const size = Math.round(mark.getBoundingClientRect().width * devicePixelRatio)
  if (src && size > 0) {
    bitmaps(src, size)
  }
}
