import { COPY, levelsOf, presetById } from '../data.js'
import { prettySlug } from '../util.js'
import { state, activeLevels, activePreset, exportLevelLabel, filenameSlug } from '../store.js'
import { escapeXml as esc, zipParts, downloadBytes, collectsLabel } from './ooxml.js'
import { rasterizeDiagram } from './graphic.js'

// Client-side .docx generation: hand-authored WordprocessingML zipped with
// fflate. Navy/teal accents match the workbench. Verified against Word's
// strict part requirements: content types, package rels, document rels, styles.

const NAVY = '0F1A2E'
const TEAL = '1A7F95'
// Secondary text uses the same navy as the body.
const GRAY = '0B2748'
const AMBER = '9A6A1F'
const RED = '90352E'

// --- low-level builders -----------------------------------------------------
function run(text, { bold, italic, color, size } = {}) {
  const props = `<w:rPr>${bold ? '<w:b/>' : ''}${italic ? '<w:i/>' : ''}${
    color ? `<w:color w:val="${color}"/>` : ''
  }${size ? `<w:sz w:val="${size}"/><w:szCs w:val="${size}"/>` : ''}</w:rPr>`
  // Statements written in a textarea can contain newlines; Word needs explicit
  // breaks, otherwise the lines silently run together.
  const body = String(text == null ? '' : text)
    .split(/\r?\n/)
    .map((line) => `<w:t xml:space="preserve">${esc(line)}</w:t>`)
    .join('<w:br/>')
  return `<w:r>${props}${body}</w:r>`
}

function p(children, { align, spacingAfter = 120, spacingBefore = 0 } = {}) {
  return `<w:p><w:pPr><w:spacing w:before="${spacingBefore}" w:after="${spacingAfter}"/>${
    align ? `<w:jc w:val="${align}"/>` : ''
  }</w:pPr>${children}</w:p>`
}

function textP(text, opts = {}) {
  return p(run(text, opts), opts)
}

function heading(text, { size = 28, color = NAVY, before = 240 } = {}) {
  return p(run(text, { bold: true, color, size }), { spacingBefore: before, spacingAfter: 120 })
}

function cell(paras, { width, fill, noWrap } = {}) {
  return `<w:tc><w:tcPr>${width ? `<w:tcW w:w="${width}" w:type="dxa"/>` : ''}${
    fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>` : ''
  }${noWrap ? '<w:noWrap/>' : ''}<w:tcMar><w:top w:w="60" w:type="dxa"/><w:left w:w="100" w:type="dxa"/><w:bottom w:w="60" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tcMar></w:tcPr>${paras}</w:tc>`
}

function table(colWidths, headerCells, bodyRows) {
  const grid = colWidths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')
  const header = `<w:tr><w:trPr><w:tblHeader/></w:trPr>${headerCells
    .map((h, i) =>
      cell(p(run(h, { bold: true, color: 'FFFFFF', size: 18 }), { spacingAfter: 0 }), {
        width: colWidths[i],
        fill: NAVY,
      })
    )
    .join('')}</w:tr>`
  const body = bodyRows
    .map(
      (cells) =>
        `<w:tr>${cells.map((c, i) => cell(c, { width: colWidths[i] })).join('')}</w:tr>`
    )
    .join('')
  return `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders>
      <w:top w:val="single" w:sz="4" w:color="D3D9E3"/><w:left w:val="single" w:sz="4" w:color="D3D9E3"/>
      <w:bottom w:val="single" w:sz="4" w:color="D3D9E3"/><w:right w:val="single" w:sz="4" w:color="D3D9E3"/>
      <w:insideH w:val="single" w:sz="4" w:color="D3D9E3"/><w:insideV w:val="single" w:sz="4" w:color="D3D9E3"/>
    </w:tblBorders><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${header}${body}</w:tbl>`
}

const pageBreak = '<w:p><w:r><w:br w:type="page"/></w:r></w:p>'

// --- document content -------------------------------------------------------
function orderedLevelRows(m) {
  // Levels in diagram order (Activities first); priority rows lead within their level.
  return levelsOf(m.presetId)
    .slice()
    .map((lvl) => ({
      lvl,
      rows: m.rows
        .filter((r) => r.levelId === lvl.id && (r.text.trim() || r.indicators.length))
        .sort((a, b) => (b.priority ? 1 : 0) - (a.priority ? 1 : 0)),
    }))
    .filter((g) => g.rows.length)
}

function sourceWords(ind) {
  return [ind.dataSource, ind.collectionMethod].filter(Boolean).join(' / ')
}

function logicModelTable(m) {
  const rows = []
  for (const { lvl, rows: levelRows } of orderedLevelRows(m)) {
    levelRows.forEach((r, i) => {
      const label = i === 0 ? exportLevelLabel(lvl, m) : ''
      let paras = p(
        run(r.text + (r.priority ? ' (priority)' : ''), {}),
        { spacingAfter: 0 }
      )
      rows.push([
        p(run(label, { bold: true, color: TEAL, size: 18 }), { spacingAfter: 0 }),
        paras,
      ])
    })
  }
  return table([1700, 8380], ['Level', 'Result statement'], rows)
}

function indicatorTable(m) {
  const rows = []
  for (const { lvl, rows: levelRows } of orderedLevelRows(m)) {
    for (const r of levelRows) {
      for (const ind of r.indicators) {
        if (!ind.statement.trim()) continue
        let indPara = p(run(ind.statement, { bold: true, size: 18 }), {
          spacingAfter: ind.definition ? 40 : 0,
        })
        if (ind.definition)
          indPara += p(run(ind.definition, { color: GRAY, size: 16 }), { spacingAfter: 0 })
        let dataPara = ''
        const words = sourceWords(ind)
        if (words) dataPara += p(run(words, { size: 16 }), { spacingAfter: 40 })
        const bits = []
        if (ind.collectsToday) bits.push('Collects today: ' + collectsLabel(ind.collectsToday, false))
        // What the grantee filled in; left out when blank so the workshop can fill it.
        if (ind.baseline) bits.push('Baseline: ' + ind.baseline)
        if (ind.target) bits.push('Target: ' + ind.target)
        if (ind.frequency) bits.push('Frequency: ' + ind.frequency)
        if (ind.notes) bits.push('Notes: ' + ind.notes)
        if (bits.length) dataPara += p(run(bits.join('. '), { color: GRAY, size: 16 }), { spacingAfter: ind.needsNewData ? 40 : 0 })
        if (ind.needsNewData)
          dataPara += p(run(COPY.export.newDataMark, { bold: true, color: RED, size: 16 }), {
            spacingAfter: 0,
          })
        if (!dataPara) dataPara = p(run('', {}), { spacingAfter: 0 })
        let verifPara = ''
        const origin = ind.origin || (ind.sourceId && indicatorOrigin(ind.sourceId))
        if (origin) verifPara += p(run(origin === 'Edited' ? COPY.export.editedOrigin : origin, { color: TEAL, size: 16 }), { spacingAfter: 0 })
        if (!verifPara) verifPara = p(run('', {}), { spacingAfter: 0 })
        rows.push([
          p(run(exportLevelLabel(lvl, m), { color: TEAL, bold: true, size: 16 }), { spacingAfter: 0 }),
          p(run(r.text + (r.priority ? ' (priority)' : ''), { size: 16 }), { spacingAfter: 0 }),
          indPara,
          dataPara,
          verifPara,
        ])
      }
    }
  }
  if (!rows.length) return textP('No indicators attached yet.', { color: GRAY })
  return table(
    [1250, 2150, 2600, 2280, 1800],
    ['Level', 'Result statement', 'Indicator', 'Data source and method', 'Origin'],
    rows
  )
}

import { indicatorById } from '../data.js'
function indicatorOrigin(id) {
  const src = indicatorById(id)
  return (src && src.origin) || ''
}

function closingPage(m) {
  let out=heading('Connections', {size:32})
  const edges=m.rows.flatMap(r=>(r.from||[]).map(id=>({from:m.rows.find(p=>p.id===id),to:r}))).filter(e=>e.from)
  if(!edges.length)out+=textP('No connections have been added yet.')
  for(const edge of edges)out+=textP(edge.from.text+' → '+edge.to.text)
  const unlinked=m.rows.filter(r=>r.text.trim()&&levelsOf(m.presetId).find(l=>l.id===r.levelId)?.order>1&&!r.from.length)
  if(unlinked.length){out+=heading('Results without connections');for(const r of unlinked)out+=textP(r.text)}
  if(m.connectionOrigin==='legacy-review')out+=textP('Connections imported from an older version should be reviewed.')
  return out
}

// Inline PNG drawing sized to the content width, scaled down if it would
// overrun a page. EMU: 914400 per inch; content width ~6.8in on Letter.
function diagramDrawing(pngW, pngH) {
  const MAX_CX = 6217920 // ~6.8in
  const MAX_CY = 7315200 // ~8in
  let cx = MAX_CX
  let cy = Math.round((cx * pngH) / pngW)
  if (cy > MAX_CY) {
    cy = MAX_CY
    cx = Math.round((cy * pngW) / pngH)
  }
  return `<w:p><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">
<wp:extent cx="${cx}" cy="${cy}"/>
<wp:docPr id="1" name="Logic model diagram"/>
<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">
<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
<pic:nvPicPr><pic:cNvPr id="1" name="diagram.png"/><pic:cNvPicPr/></pic:nvPicPr>
<pic:blipFill><a:blip r:embed="rIdDiagram"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>
<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>
</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`
}

function documentXml(m, diagram) {
  const preset = presetById(m.presetId)
  const meta = [m.sector ? 'Program area: ' + (m.sector==='other' ? m.otherSector || 'Other program area' : prettySlug(m.sector)) : '', 'Structure: ' + preset.name]
    .filter(Boolean)
    .join('   |   ')
  const body =
    heading(m.title || 'Logic model', { size: 40, before: 0 }) +
    textP(meta, { color: GRAY, size: 18 }) +
    heading('Logic model', { size: 28 }) +
    logicModelTable(m) +
    (diagram
      ? pageBreak + heading('Diagram', { size: 28, before: 0 }) + diagramDrawing(diagram.width, diagram.height)
      : '') +
    pageBreak +
    heading('Indicators', { size: 28, before: 0 }) +
    indicatorTable(m) +
    pageBreak +
    closingPage(m)
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<w:body>${body}
<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1080" w:right="1080" w:bottom="1080" w:left="1080" w:header="720" w:footer="720"/></w:sectPr>
</w:body></w:document>`
}

const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:color w:val="1B2433"/></w:rPr></w:rPrDefault>
<w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
</w:styles>`

const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Default Extension="png" ContentType="image/png"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
</Types>`

const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
</Relationships>`

function docRelsXml(withDiagram) {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
${withDiagram ? '<Relationship Id="rIdDiagram" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/diagram.png"/>' : ''}
</Relationships>`
}

function coreXml(m) {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:title>${esc(m.title || 'Logic model')}</dc:title>
<dc:creator>Logic Model Builder</dc:creator>
</cp:coreProperties>`
}

export function exportDocx() {
  const m = JSON.parse(JSON.stringify(state.model))
  const hasRows = m.rows.some((r) => r.text.trim())
  // Require the diagram when the model has statements, so a failed render
  // cannot silently produce an incomplete Word model.
  const withDiagram = hasRows ? rasterizeDiagram(m) : Promise.resolve(null)
  return withDiagram.then((diagram) => {
    if (hasRows && !diagram) throw new Error('The Word diagram could not be created in this browser')
    const parts = {
      '[Content_Types].xml': contentTypesXml,
      '_rels/.rels': relsXml,
      'docProps/core.xml': coreXml(m),
      'word/document.xml': documentXml(m, diagram),
      'word/_rels/document.xml.rels': docRelsXml(!!diagram),
      'word/styles.xml': stylesXml,
    }
    if (diagram) parts['word/media/diagram.png'] = diagram.bytes
    downloadBytes(
      zipParts(parts),
      filenameSlug(m.title) + '.docx',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    )
  })
}
