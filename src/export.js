import { state, activeLevels, exportLevelLabel } from './store.js'
import { COPY, indicatorById } from './data.js'
import { escapeHtml } from './util.js'
import { buildDiagramSvg } from './ui/diagram.js'

// Opens a clean, print-ready document in a new tab. The grantee prints it to PDF
// or saves the page. No server, no library, works offline.
export function exportDocument() {
  const html = buildDocHtml(state.model)
  const w = window.open('', '_blank')
  if (!w) {
    throw new Error('Allow pop-ups to open the print document')
  }
  w.document.open()
  w.document.write(html)
  w.document.close()
}

function indMeta(ind) {
  const parts = []
  if (ind.baseline) parts.push('Baseline: ' + escapeHtml(ind.baseline))
  if (ind.target) parts.push('Target: ' + escapeHtml(ind.target))
  if (ind.frequency) parts.push('Frequency: ' + escapeHtml(ind.frequency))
  if (ind.notes) parts.push('Notes: ' + escapeHtml(ind.notes))
  return parts.length ? `<span class="meta">${parts.join('; ')}</span>` : ''
}

function renderIndicator(ind) {
  const src = ind.sourceId && indicatorById(ind.sourceId)
  const origin = ind.origin || (src && src.origin) || ''
  const source = [ind.dataSource, ind.collectionMethod].filter(Boolean).join(' / ')
  return `<li>
    <span class="ind-stmt">${escapeHtml(ind.statement)}</span>
    ${ind.needsNewData ? `<span class="flag">${escapeHtml(COPY.export.newDataMark)}</span>` : ''}
    ${ind.definition ? `<div class="ind-detail">${escapeHtml(ind.definition)}</div>` : ''}
    ${source ? `<div class="ind-detail">${escapeHtml(COPY.measurability.sourceLabel)}: ${escapeHtml(source)}</div>` : ''}
    ${origin ? `<div class="ind-detail src">${escapeHtml(origin === 'Edited' ? COPY.export.editedOrigin : origin)}</div>` : ''}
    ${indMeta(ind)}
  </li>`
}

function closingSection(m) {
  const connections=m.rows.flatMap(r=>(r.from||[]).map(id=>({from:m.rows.find(p=>p.id===id),to:r}))).filter(e=>e.from)
  return `<div class="closing"><h2>Connections</h2>${connections.length?connections.map(edge=>`<p>${escapeHtml(edge.from.text)} → ${escapeHtml(edge.to.text)}</p>`).join(''):'<p>No connections have been added yet.</p>'}</div>`
}

function buildDocHtml(m) {
  const sections = activeLevels()
    .slice() // diagram order, Activities first
    .map((lvl) => {
      const rows = m.rows
        .filter((r) => r.levelId === lvl.id && (r.text || (r.indicators && r.indicators.length)))
        .sort((a, b) => (b.priority ? 1 : 0) - (a.priority ? 1 : 0))
      if (!rows.length) return ''
      return `
      <h2>${escapeHtml(exportLevelLabel(lvl))}</h2>
      ${rows
        .map(
          (r) => `
        <div class="doc-row">
          <p class="doc-text">${escapeHtml(r.text)}${r.priority ? ' (priority)' : ''}</p>
          ${
            r.indicators && r.indicators.filter((i) => i.statement.trim()).length
              ? `<ul class="doc-inds">${r.indicators
                  .filter((i) => i.statement.trim())
                  .map(renderIndicator)
                  .join('')}</ul>`
              : ''
          }
        </div>`
        )
        .join('')}`
    })
    .join('')

  // The diagram page: same renderer as the Diagram view, inlined so it prints.
  let diagramSection = ''
  if (m.rows.some((r) => r.text.trim())) {
    const built = buildDiagramSvg(m, { plainLabels: true, width: 1000 })
    diagramSection = `<div class="diagram"><h2>Diagram</h2><div class="diagram-svg">${built.svg}</div></div>`
  }

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8" />
<title>${escapeHtml(m.title)}</title>
<style>
  body { font-family: Georgia, "Times New Roman", serif; max-width: 760px; margin: 40px auto; padding: 0 24px; color: #1f2733; line-height: 1.5; }
  h1 { font-size: 24px; margin: 0 0 4px; }
  h2 { font-size: 15px; color: #1a7f95; text-transform: uppercase; letter-spacing: 0.5px; border-bottom: 1px solid #e2e5ea; padding-bottom: 4px; margin: 26px 0 8px; }
  .doc-row { margin: 8px 0 14px; }
  .doc-text { margin: 0 0 3px; font-weight: 600; white-space: pre-wrap; }
  .pri { color: #9a6a1f; font-size: 12px; text-transform: uppercase; letter-spacing: 0.5px; }
  .doc-inds { margin: 4px 0 0; padding-left: 20px; font-size: 14px; }
  .doc-inds li { margin: 3px 0 8px; }
  .ind-stmt { font-weight: 600; white-space: pre-wrap; }
  .ind-detail { font-size: 12.5px; color: #0b2748; white-space: pre-wrap; }
  .ind-detail.src { color: #1a7f95; }
  .flag { font-size: 11px; font-weight: 700; color: #90352e; border: 1px solid #e6b6b0; border-radius: 8px; padding: 0 6px; margin-left: 6px; white-space: nowrap; }
  .meta { color: #0b2748; font-size: 12.5px; }
  .closing { page-break-before: always; margin-top: 36px; }
  .closing .sothat { color: #1a7f95; font-style: italic; margin: 2px 0; }
  .closing .chain-level { margin: 2px 0; }
  .diagram { page-break-before: always; margin-top: 36px; }
  .diagram-svg svg { max-width: 100%; height: auto; border: 1px solid #e2e5ea; }
  .foot { margin-top: 32px; font-size: 12px; color: #0b2748; }
  @media print { body { margin: 0; max-width: none; } .diagram-svg svg { border: none; } }
</style></head>
<body>
  <h1>${escapeHtml(m.title)}</h1>
  ${sections || '<p>This logic model is empty.</p>'}
  ${diagramSection}
  ${closingSection(m)}

</body></html>`
}
