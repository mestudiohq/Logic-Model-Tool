// Reference data. The shipped library is imported (Vite inlines JSON) so the built
// app runs from file:// on its own. A different library can replace it at startup:
// a logic-model-library.js file beside the page, or a file the person chooses
// (src/library-source.js). The exports below are live bindings, so every module
// sees whichever library is in use.
import indicatorsData from '../data/indicators.json'
import modelsData from '../data/models.json'
import spineData from '../data/spine.json'
import statementsData from '../data/statements.json'
import copyData from '../config/copy.json'
import libraryInfo from '../data/library-info.json'
import { getUserBank } from './userbank.js'

// --- ladder presets ---------------------------------------------------------
// Every *.json in config/presets/ is a preset; dropping a new file in is the
// whole job of adding a preset (levels, teaching copy, and data mapping all
// live in the file).
const presetModules = import.meta.glob('../config/presets/*.json', { eager: true })
export const PRESETS = Object.values(presetModules)
  .map((m) => m.default || m)
  .sort((a, b) => a.order - b.order)

export const DEFAULT_PRESET_ID = 'gac-5' // legacy models predate presets and are 5-level
export const presetById = (id) =>
  PRESETS.find((p) => p.id === id) || PRESETS.find((p) => p.id === DEFAULT_PRESET_ID)

export function levelsOf(presetId) {
  return presetById(presetId).levels.slice().sort((a, b) => a.order - b.order)
}
export function levelOf(presetId, levelId) {
  return presetById(presetId).levels.find((l) => l.id === levelId)
}

export const COPY = copyData

// --- the library in use ------------------------------------------------------
const BUILT_IN = {
  statements: statementsData.statements || [],
  indicators: indicatorsData.indicators || [],
  models: modelsData.models || [],
  spine: spineData || {},
}
export let INDICATORS = BUILT_IN.indicators
export let EXAMPLE_MODELS = BUILT_IN.models
export let SPINE = BUILT_IN.spine
let STATEMENTS = BUILT_IN.statements

// Which library is in use: 'built-in', 'folder' (the file beside the page) or
// 'chosen' (a file the person picked), plus any warning to show about it.
export const LIBRARY = { source: 'built-in', name: '', warning: '', folderAvailable: false, date: libraryInfo.libraryDate || '' }

// The edition (a date, YYYY-MM-DD) of the library built into this page.
export const BUILT_IN_DATE = libraryInfo.libraryDate || ''

export function builtInLibrary() {
  return BUILT_IN
}
export function libraryCounts() {
  return { statements: STATEMENTS.length, indicators: INDICATORS.length, models: EXAMPLE_MODELS.length }
}
export function useLibrary(lib, source, name) {
  STATEMENTS = lib.statements
  INDICATORS = lib.indicators
  EXAMPLE_MODELS = lib.models || []
  SPINE = lib.spine || {}
  LIBRARY.source = source
  LIBRARY.name = name || ''
  LIBRARY.date = lib.libraryDate || (source === 'built-in' ? BUILT_IN_DATE : '')
}

// A library file must carry statements and indicators the ladder can place;
// returns what is wrong, in plain words, or '' when it can be used.
const DATA_LEVELS = new Set(['L1', 'L2', 'L3', 'L4', 'L5'])
export function validateLibrary(lib) {
  if (!lib || typeof lib !== 'object' || Array.isArray(lib)) return 'it does not contain a library'
  if (!Array.isArray(lib.statements) || !lib.statements.length) return 'it has no statements'
  if (!Array.isArray(lib.indicators) || !lib.indicators.length) return 'it has no indicators'
  if (lib.models != null && !Array.isArray(lib.models)) return 'its example programs are not a list'
  if (lib.spine != null && (typeof lib.spine !== 'object' || Array.isArray(lib.spine))) return 'its statement-to-indicator links are not in the right shape'
  const bad = (what, i, why) => `${what} ${i + 1} ${why}`
  for (const [i, s] of lib.statements.entries()) {
    if (!s || typeof s.id !== 'string' || typeof s.text !== 'string' || !s.text.trim()) return bad('statement', i, 'has no id or text')
    if (!DATA_LEVELS.has(s.levelId)) return bad('statement', i, `has an unknown level "${s.levelId}" (use L1 to L5)`)
  }
  for (const [i, ind] of lib.indicators.entries()) {
    if (!ind || typeof ind.id !== 'string' || typeof ind.statement !== 'string' || !ind.statement.trim()) return bad('indicator', i, 'has no id or wording')
    if (!DATA_LEVELS.has(ind.levelId)) return bad('indicator', i, `has an unknown level "${ind.levelId}" (use L1 to L5)`)
  }
  for (const [i, m] of (lib.models || []).entries()) {
    if (!m || typeof m.id !== 'string' || typeof m.title !== 'string' || !Array.isArray(m.rows)) return bad('example program', i, 'has no id, title or rows')
    for (const r of m.rows) if (!r || typeof r.text !== 'string' || !DATA_LEVELS.has(r.levelId)) return bad('example program', i, 'has a row with no text or an unknown level')
  }
  const unique = (list, label) => {
    const seen = new Set()
    for (const item of list) { if (!item.id || seen.has(item.id)) return label + ' IDs must be unique'; seen.add(item.id) }
    return ''
  }
  for (const [list,label] of [[lib.statements,'statement'],[lib.indicators,'indicator'],[lib.models || [],'example program']]) { const why=unique(list,label); if(why) return why }
  const indicatorIds = new Set(lib.indicators.map(i=>i.id))
  for (const [id,links] of Object.entries(lib.spine || {})) if (!Array.isArray(links) || links.some(link=>!link || typeof link.indicatorId !== 'string' || !indicatorIds.has(link.indicatorId))) return 'a statement-to-indicator link is invalid'
  for (const model of lib.models || []) {
    if (model.rows.some(r=>typeof r.id !== 'string' || !r.id)) return 'example rows need unique IDs'
    const why=unique(model.rows,'example row'); if(why) return why
    const rowIds = new Set(model.rows.map(r=>r.id))
    for(const r of model.rows) {
      if(r.indicatorIds != null && (!Array.isArray(r.indicatorIds) || r.indicatorIds.some(id=>!indicatorIds.has(id)))) return 'an example indicator reference is invalid'
      if(r.from != null && (!Array.isArray(r.from) || r.from.some(id=>!rowIds.has(id)||id===r.id))) return 'an example connection is invalid'
    }
  }
  for(const ind of lib.indicators) for(const k of ['definition','dataSource','collectionMethod','origin']) if(ind[k]!=null && typeof ind[k]!=='string') return 'indicator details must be text'
  return ''
}

export const indicatorById = (id) => INDICATORS.find((i) => i.id === id)

// A preset level accepts every indicator whose dataset tag (stable L1-L5) is in
// its dataLevelIds; the 4-level Outcome level accepts both L3 and L4.
export const indicatorsForPresetLevel = (level) =>
  INDICATORS.filter((i) => level.dataLevelIds.includes(i.levelId))

// --- statement library ------------------------------------------------------
// Merged from the example models' rows (id = row id) and data/statements.json
// (id = statement id). Both id kinds are spine keys. Entries carry the dataset
// levelId (L1-L5); group them under preset levels via dataLevelIds.
export function getStatementLibrary(sector) {
  const out = []
  const seen = new Set()
  const push = (e) => {
    const key = (e.yours ? 'yours::' : 'library::') + e.levelId + '::' + e.text.toLowerCase()
    if (e.text && !seen.has(key)) {
      seen.add(key)
      out.push(e)
    }
  }
  // The user's personal bank leads: statements they saved to reuse.
  for (const u of getUserBank()) {
    push({ id: u.id, levelId: u.levelId, sector: u.sector || '', text: u.text, indicatorIds: [], yours: true })
  }
  for (const s of STATEMENTS) {
    push({
      id: s.id,
      levelId: s.levelId,
      sector: s.sector || '',
      text: s.text,
      // What the library suggests for this statement, so picking one brings its
      // indicators with it. Dedup runs on level plus text, so the statement has to
      // be pushed before any template row that repeats its wording, or the row's id
      // wins and the suggestions are lost.
      indicatorIds: (SPINE[s.id] || []).map((e) => e.indicatorId),
    })
  }
  for (const m of EXAMPLE_MODELS) {
    for (const r of m.rows || []) {
      push({
        id: r.id,
        levelId: r.levelId,
        sector: m.sector || '',
        text: r.text,
        indicatorIds: r.indicatorIds || [],
      })
    }
  }
  if (sector) {
    // Same-sector statements first; other sectors stay available below them.
    out.sort((a, b) => (a.sector === sector ? 0 : 1) - (b.sector === sector ? 0 : 1))
  }
  return out
}

export function statementsForPresetLevel(level, sector) {
  return getStatementLibrary(sector).filter((s) => level.dataLevelIds.includes(s.levelId))
}

// Distinct sectors present in the shipped data, for the orientation pick.
export function getSectors() {
  const seen = new Map()
  // The statements are the authority on which sectors exist; a template model is
  // an extra, so a sector with no model still appears.
  for (const s of STATEMENTS) {
    if (s.sector && !seen.has(s.sector)) seen.set(s.sector, { id: s.sector, exampleModel: null })
  }
  for (const m of EXAMPLE_MODELS) {
    if (m.sector) seen.set(m.sector, { id: m.sector, exampleModel: m })
  }
  return [...seen.values()]
}

export const exampleModelForSector = (sector) =>
  EXAMPLE_MODELS.find((m) => m.sector === sector) || null

// --- suggestions ------------------------------------------------------------
// The library carries a data source rather than a burden rating, so closeness to
// hand is the order: what the organization already records, then what it can ask
// its own participants, then a partner's records, then published statistics.
const SOURCE_RANK = {
  'Program records': 0,
  Participants: 1,
  'Partner or employer': 2,
  'Public data': 3,
}

// Item D, the indicator half: how many indicators per statement the tool steers
// a user toward. Configurable in copy.json, like the outcome nudge.
export const INDICATOR_MAX = COPY.nudge.indicatorMax ?? 2

export function sourceRank(s) {
  return SOURCE_RANK[s || ''] ?? 4
}

// What to offer instead of an indicator the grantee says they cannot collect:
// the statement's other suggested measures, closest data first. The delivered
// library gives most statements a single measure, so for most rows this is
// empty and the tool says so and offers the write-your-own route instead.
export function alternativesFor(statementId, row, max = 2) {
  // Only measures of the same statement: an indicator from elsewhere at the same
  // level does not measure what this row claims, and offering one would be worse
  // than offering none. Anything already on the row is excluded, so a swap can
  // never leave the same indicator twice.
  const onRow = new Set((row && row.indicators ? row.indicators : []).map((i) => i.sourceId).filter(Boolean))
  return suggestionsForStatement(statementId)
    .map((s) => s.indicator)
    .filter((i) => !onRow.has(i.id))
    .sort((a, b) => sourceRank(a.dataSource) - sourceRank(b.dataSource))
    .slice(0, max)
}

// Spine suggestions for a statement id: MATCH before PARTIAL, then the data
// closest to hand first. Returns [{indicator, verdict}].
export function suggestionsForStatement(statementId) {
  if (!statementId || !SPINE[statementId]) return []
  return SPINE[statementId]
    .map((e) => ({ indicator: indicatorById(e.indicatorId), verdict: e.verdict }))
    .filter((e) => e.indicator)
    .sort(
      (a, b) =>
        (a.verdict === 'MATCH' ? 0 : 1) - (b.verdict === 'MATCH' ? 0 : 1) ||
        sourceRank(a.indicator.dataSource) - sourceRank(b.indicator.dataSource)
    )
}

function sourceStatement(id) {
  return getStatementLibrary().find(s=>!s.yours && s.id===id) || STATEMENTS.find(s=>s.id===id) || EXAMPLE_MODELS.flatMap(m=>m.rows).find(s=>s.id===id)
}

// A source relationship is useful only while the statement still matches it.
// Custom wording gets exact wording matches or an honest absence, never a weak
// keyword match labeled as a recommendation.
export function indicatorsForRow(row) {
  const normalize = text => String(text || '').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim()
  const library = getStatementLibrary().filter(s=>!s.yours)
  const source = sourceStatement(row.statementId)
  let refs = []
  if(source && normalize(source.text)===normalize(row.text)) refs=[source]
  else refs=library.filter(s=>normalize(s.text)===normalize(row.text))
  const ids = new Set(refs.flatMap(s=>[...(s.indicatorIds||[]),...suggestionsForStatement(s.id).map(e=>e.indicator.id)]))
  if (!refs.length) return []
  return [...ids].map(indicatorById).filter(Boolean).sort((a,b)=>sourceRank(a.dataSource)-sourceRank(b.dataSource))
}

// Order hint only: an edited library statement with no exact link still lists
// its source statement's indicators first. It removes nothing and is never
// shown as a recommendation.
export function suggestionOrderIds(row) {
  const exact = indicatorsForRow(row)
  if (exact.length || !row.statementId) return new Set(exact.map(i=>i.id))
  return new Set(indicatorsForRow({ statementId: row.statementId, text: sourceStatement(row.statementId)?.text }).map(i=>i.id))
}

export function statementProgramArea(row, level) {
  if (!row) return ''
  const source = STATEMENTS.find(s => s.id === row.statementId)
  if (source) return source.sector || ''
  const example = EXAMPLE_MODELS.find(model => model.rows.some(s => s.id === row.statementId))
  if (example?.sector) return example.sector
  const text = row.text.trim().toLowerCase()
  const matchingSectors = new Set(STATEMENTS.filter(s =>
    s.sector && level.dataLevelIds.includes(s.levelId) && s.text.trim().toLowerCase() === text
  ).map(s => s.sector))
  return matchingSectors.size === 1 ? matchingSectors.values().next().value : ''
}

export function currentLibrary() { return {schemaVersion:'3.0',libraryDate:LIBRARY.date,statements:STATEMENTS,indicators:INDICATORS,models:EXAMPLE_MODELS,spine:SPINE} }
