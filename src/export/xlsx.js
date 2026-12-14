import { state, activeLevels, exportLevelLabel, filenameSlug } from '../store.js'
import { COPY } from '../data.js'
import { escapeXml as esc, zipParts, downloadBytes, collectsLabel } from './ooxml.js'

// Client-side .xlsx generation: hand-authored SpreadsheetML (inline strings,
// no shared-strings table) zipped with fflate. Two sheets: the indicator
// tracking table, with baseline / target / frequency as the grantee filled them in
// (blank where they did not, for the workshop) and notes blank, and the logic
// model itself, so the workbook carries both.

const HEADERS = [
  'Level',
  'Result statement',
  'Indicator',
  'Definition',
  'Data source',
  'Collection method',
  'Collects today',
  'Baseline',
  'Target',
  'Frequency',
  'Notes',
  'Origin',
  'Original library reference',
]
const WIDTHS = [14, 34, 38, 40, 22, 24, 26, 10, 10, 12, 24, 20, 40]

function colLetter(n) {
  let s = ''
  n += 1
  while (n > 0) {
    s = String.fromCharCode(65 + ((n - 1) % 26)) + s
    n = Math.floor((n - 1) / 26)
  }
  return s
}

// Excel cannot open a file with a cell over 32,767 characters. Longer text is cut
// to 32,000 (note included) and the cell says so; the full text stays in the saved file.
export const CELL_LIMIT = 32000
const CUT_NOTE = ' [Shortened to fit Excel. Use Save editable file to keep the full text.]'
export function fitCell(value) {
  const text = String(value)
  return text.length > CELL_LIMIT ? text.slice(0, CELL_LIMIT - CUT_NOTE.length) + CUT_NOTE : text
}

function cellXml(rowIdx, colIdx, value, styleId) {
  const ref = colLetter(colIdx) + (rowIdx + 1)
  if (value === '' || value == null) return `<c r="${ref}" s="${styleId}"/>`
  value = fitCell(value)
  return `<c r="${ref}" s="${styleId}" t="inlineStr"><is><t xml:space="preserve">${esc(value)}</t></is></c>`
}

function sheetRows(m) {
  const rows = []
  const levels = activeLevels().slice() // diagram order, Activities first
  for (const lvl of levels) {
    const levelRows = m.rows
      .filter((r) => r.levelId === lvl.id && (r.text.trim() || r.indicators.length))
      .sort((a, b) => (b.priority ? 1 : 0) - (a.priority ? 1 : 0))
    for (const r of levelRows) {
      const inds = r.indicators.filter((ind) => ind.statement.trim())
      // Every result statement gets a line, so one still waiting for its
      // indicator shows as a gap to fill rather than silently missing.
      if (!inds.length) {
        if (lvl.allowIndicators && r.text.trim())
          rows.push([exportLevelLabel(lvl), r.text + (r.priority ? ' (priority)' : ''), NO_INDICATOR, '', '', '', '', '', '', '', '', '', ''])
        continue
      }
      for (const ind of inds) {
        rows.push([
          exportLevelLabel(lvl),
          r.text + (r.priority ? ' (priority)' : ''),
          ind.statement,
          ind.definition || '',
          ind.dataSource || '',
          ind.collectionMethod || '',
          collectsLabel(ind.collectsToday, ind.needsNewData),
          ind.baseline || '',
          ind.target || '',
          ind.frequency || '',
          ind.notes || '',
          ind.edited ? 'Edited from a library indicator' : ind.origin || '',
          ind.original ? ind.original.statement : '',
        ])
      }
    }
  }
  return rows
}

const NO_INDICATOR = 'No indicator chosen yet'

// The logic model as a table: every statement, in diagram order (Activities first), with
// its priority mark and what it follows from.
const MODEL_HEADERS = ['Level', 'Statement', 'Priority', 'Follows from']
const MODEL_WIDTHS = [22, 60, 10, 50]

function modelRows(m) {
  const rows = []
  const byId = new Map(m.rows.map((r) => [r.id, r]))
  for (const lvl of activeLevels().slice()) {
    const levelRows = m.rows
      .filter((r) => r.levelId === lvl.id && r.text.trim())
      .sort((a, b) => (b.priority ? 1 : 0) - (a.priority ? 1 : 0))
    for (const r of levelRows) {
      const from = (r.from || []).map((id) => byId.get(id)).filter((p) => p && p.text.trim())
      rows.push([
        exportLevelLabel(lvl),
        r.text,
        r.priority ? 'Yes' : '',
        from.map((p) => p.text).join('\n'),
      ])
    }
  }
  return rows
}

function sheetXml(m) {
  return worksheetXml(HEADERS, WIDTHS, sheetRows(m))
}

function worksheetXml(headers, widths, data) {
  const cols = widths.map(
    (w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`
  ).join('')
  const header = `<row r="1">${headers.map((h, c) => cellXml(0, c, h, 1)).join('')}</row>`
  const body = data
    .map(
      (vals, ri) =>
        `<row r="${ri + 2}">${vals.map((v, c) => cellXml(ri + 1, c, v, 2)).join('')}</row>`
    )
    .join('')
  const lastRef = colLetter(headers.length - 1) + (data.length + 1)
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<sheetPr><pageSetUpPr autoPageBreaks="0" fitToPage="1"/></sheetPr>
<dimension ref="A1:${lastRef}"/>
<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
<cols>${cols}</cols>
<sheetData>${header}${body}</sheetData>
<autoFilter ref="A1:${lastRef}"/>
<printOptions horizontalCentered="1"/>
<pageMargins left="0.3" right="0.3" top="0.5" bottom="0.5" header="0.2" footer="0.2"/>
<pageSetup paperSize="1" orientation="landscape" fitToWidth="1" fitToHeight="0"/>
</worksheet>`
}

const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="2"><font><sz val="11"/><name val="Calibri"/><color rgb="FF1B2433"/></font>
<font><b/><sz val="11"/><name val="Calibri"/><color rgb="FFFFFFFF"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FF0F1A2E"/><bgColor rgb="FF0F1A2E"/></patternFill></fill></fills>
<borders count="2"><border/><border><left style="thin"><color rgb="FFD3D9E3"/></left><right style="thin"><color rgb="FFD3D9E3"/></right><top style="thin"><color rgb="FFD3D9E3"/></top><bottom style="thin"><color rgb="FFD3D9E3"/></bottom></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="3">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment vertical="center"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
</cellXfs>
</styleSheet>`

const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`

const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`

const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets><sheet name="Indicator tracking" sheetId="1" r:id="rId1"/><sheet name="Logic model" sheetId="2" r:id="rId3"/></sheets>
</workbook>`

const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
</Relationships>`

export function exportXlsx() {
  const m = state.model
  const bytes = zipParts({
    '[Content_Types].xml': contentTypesXml,
    '_rels/.rels': relsXml,
    'xl/workbook.xml': workbookXml,
    'xl/_rels/workbook.xml.rels': workbookRelsXml,
    'xl/styles.xml': stylesXml,
    'xl/worksheets/sheet1.xml': sheetXml(m),
    'xl/worksheets/sheet2.xml': worksheetXml(MODEL_HEADERS, MODEL_WIDTHS, modelRows(m)),
  })
  downloadBytes(
    bytes,
    filenameSlug(m.title) + '.xlsx',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  )
}
