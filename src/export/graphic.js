import { strToU8 } from 'fflate'
import { state, filenameSlug } from '../store.js'
import { buildDiagramSvg } from '../ui/diagram.js'
import { downloadBytes } from './ooxml.js'

// Diagram exports. One source of truth: the same buildDiagramSvg that renders
// the on-screen Diagram view. The SVG is fully self-contained (system fonts,
// no external references), which keeps rasterization un-tainted under file://.

const EXPORT_WIDTH = 1240

export function diagramSvg(model, width = EXPORT_WIDTH) {
  return buildDiagramSvg(model || state.model, { width, fitContent: true, plainLabels: true })
}

export function exportSvg() {
  const m = state.model
  const { svg } = diagramSvg(m)
  downloadBytes(strToU8(svg), filenameSlug(m.title) + '-diagram.svg', 'image/svg+xml')
}

// Rasterize to PNG bytes at 2x. Resolves null when the browser cannot
// rasterize (callers degrade gracefully rather than throwing mid-export).
export function rasterizeDiagram(model, scale = 2) {
  const { svg, width, height } = diagramSvg(model)
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => {
      try {
        const c = document.createElement('canvas')
        const safeScale = Math.min(scale, 16000 / width, 16000 / height, Math.sqrt(16000000 / (width * height)))
        c.width = Math.max(1, Math.round(width * safeScale))
        c.height = Math.max(1, Math.round(height * safeScale))
        const ctx = c.getContext('2d')
        ctx.fillStyle = '#FFFFFF'
        ctx.fillRect(0, 0, c.width, c.height)
        ctx.drawImage(img, 0, 0, c.width, c.height)
        c.toBlob((blob) => {
          if (!blob) return resolve(null)
          blob
            .arrayBuffer()
            .then((buf) => resolve({ bytes: new Uint8Array(buf), width: c.width, height: c.height }))
            .catch(() => resolve(null))
        }, 'image/png')
      } catch (e) {
        resolve(null)
      }
    }
    img.onerror = () => resolve(null)
    try { img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg) } catch { resolve(null) }
  })
}

export async function exportPng() {
  const model = JSON.parse(JSON.stringify(state.model))
  const rendered = await rasterizeDiagram(model)
  if (!rendered) throw new Error('The diagram could not be rendered in this browser')
  downloadBytes(rendered.bytes, filenameSlug(model.title) + '-diagram.png', 'image/png')
}
