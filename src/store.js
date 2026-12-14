import {
  EXAMPLE_MODELS,
  indicatorById,
  presetById,
  levelsOf,
  levelOf,
  PRESETS,
  DEFAULT_PRESET_ID,
  getStatementLibrary,
} from './data.js'
import { getUserBank, clearUserBank } from './userbank.js'

const KEY = 'lmb.project.v1'
// Origin given to a library indicator whose wording the person has changed.
export const EDITED_ORIGIN = 'Edited'
const SCHEMA_VERSION = '2.0'
const listeners = new Set()

export const state = { view: 'landing', model: null, selectedRowId: null, drawer: false }

export function setSelectedRow(id) {
  state.selectedRowId = id
  // Targeting a row opens the library drawer; finishing (Done) closes it.
  state.drawer = !!id
  emit()
}
// Which indicator box to put the cursor in after the next render (Write your own).
export const focusNext = { row: null }
// Stop attaching to a row but keep the library open to browse.
export function clearTarget() {
  state.selectedRowId = null
  emit()
}
// The library drawer on the right: opened to browse, or by "Add from library".
export function setDrawer(open) {
  state.drawer = !!open
  if (!open) state.selectedRowId = null
  emit()
}

export function subscribe(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
function emit() {
  listeners.forEach((fn) => fn())
}

export function uid(prefix) {
  return prefix + '-' + Math.random().toString(36).slice(2, 9)
}

export function setView(v) {
  state.view = v
  emit()
}

// --- preset helpers ---------------------------------------------------------
export function activePreset() {
  return presetById(state.model ? state.model.presetId : DEFAULT_PRESET_ID)
}
export function activeLevels() {
  return levelsOf(state.model ? state.model.presetId : DEFAULT_PRESET_ID)
}
export function activeLevel(levelId) {
  return levelOf(state.model ? state.model.presetId : DEFAULT_PRESET_ID, levelId)
}
export function allowsIndicators(levelId, presetId = state.model?.presetId || DEFAULT_PRESET_ID) {
  return levelOf(presetId, levelId)?.allowIndicators === true
}
// Display label for a level: the model's rename if present, else the preset default.
export function levelLabel(level) {
  const o = state.model && state.model.labelOverrides
  return (o && o[level.id]) || level.label
}
// Name used in exported files: preset names lose their on-screen "*" marker.
// A name the person typed is kept exactly.
export function exportLevelLabel(level, model = state.model) {
  const o = model && model.labelOverrides
  return (o && o[level.id]) || level.label.replace(/\s*\*$/, '')
}
export function setLevelLabel(levelId, label) {
  if (!state.model) return
  if (!state.model.labelOverrides) state.model.labelOverrides = {}
  const trimmed = (label || '').trim()
  const preset = activePreset()
  const def = preset.levels.find((l) => l.id === levelId)
  const before = state.model.labelOverrides[levelId]
  if (!trimmed || (def && trimmed === def.label)) delete state.model.labelOverrides[levelId]
  else state.model.labelOverrides[levelId] = trimmed
  // Only an actual change of name counts as the person's work.
  if (before !== state.model.labelOverrides[levelId]) persist()
}

// --- level mapping between presets -------------------------------------------
// Presets are matched on meaning, not position: each level declares which
// dataset levels (the stable L1-L5 indicator tags) it accepts, so a level maps
// to the target level that accepts the same data. Where several target levels
// qualify (the 4-level Outcome accepts both L3 and L4), the one whose nudge
// behavior matches wins, which keeps a Goal a Goal and an Outcome an Outcome.
function mapLevelId(levelId, toPreset) {
  const to = levelsOf(toPreset.id)
  if (to.some((l) => l.id === levelId)) return levelId
  const from = PRESETS.flatMap((p) => p.levels).find((l) => l.id === levelId)
  if (!from) return to[to.length - 1].id
  const shares = to.filter((l) => l.dataLevelIds.some((d) => from.dataLevelIds.includes(d)))
  if (shares.length === 1) return shares[0].id
  if (shares.length > 1) {
    const sameRole = shares.find(
      (l) => (l.recommendedMax != null) === (from.recommendedMax != null)
    )
    return (sameRole || shares[shares.length - 1]).id
  }
  const byOrder = to.find((l) => l.order === from.order)
  return (byOrder || to[to.length - 1]).id
}

// --- migration --------------------------------------------------------------
// Accepts any historical model shape (pre-preset v1 localStorage/JSON) and
// returns the current shape. Legacy models default to the 5-level preset,
// whose level ids match the historical L1-L5, so rows load unchanged.
export function migrateModel(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || !Array.isArray(input.rows)) return null
  if (input.statements || (Array.isArray(input.indicators) && !input.rows)) throw new Error('This is a library file. Choose an editable model file.')
  const version = Number.parseFloat(input.schemaVersion || '1')
  if (!Number.isFinite(version) || version > Number(SCHEMA_VERSION)) throw new Error('This editable file uses a newer format. Open it in the version that created it. Your current work is unchanged.')
  const m = JSON.parse(JSON.stringify(input))
  if (m.presetId && !PRESETS.some(p => p.id === m.presetId)) throw new Error('This file uses an unsupported model structure. Your current work is unchanged.')
  m.presetId ||= DEFAULT_PRESET_ID
  const text = (value, label, fallback = '') => {
    if (value == null) return fallback
    if (typeof value !== 'string') throw new Error(label + ' must be text. Your current work is unchanged.')
    return value
  }
  m.title = text(m.title, 'Program title', 'Untitled program')
  m.sector = text(m.sector, 'Program area')
  m.otherSector = text(m.otherSector, 'Other program area')
  if (!m.labelOverrides || typeof m.labelOverrides !== 'object' || Array.isArray(m.labelOverrides)) m.labelOverrides = {}
  for (const [id,label] of Object.entries(m.labelOverrides)) m.labelOverrides[id] = text(label, 'Level name')
  m.drafts ||= {}
  if (typeof m.drafts !== 'object' || Array.isArray(m.drafts)) throw new Error('Statement drafts are not in the right format.')
  for (const [id,value] of Object.entries(m.drafts)) m.drafts[id] = text(value, 'Statement draft')
  m.draftAssumptions ||= {}
  if (typeof m.draftAssumptions !== 'object' || Array.isArray(m.draftAssumptions)) throw new Error('Assumption drafts are not in the right format.')
  for (const [id,value] of Object.entries(m.draftAssumptions)) m.draftAssumptions[id] = text(value, 'Assumption draft')
  m.workspace = m.workspace && typeof m.workspace === 'object' && !Array.isArray(m.workspace) ? m.workspace : {}
  if (m.guided != null && (typeof m.guided !== 'object' || typeof m.guided.step !== 'number')) delete m.guided
  const seen = new Set()
  const preset = presetById(m.presetId)
  for (const r of m.rows) {
    if (!r || typeof r !== 'object' || Array.isArray(r)) throw new Error('This file contains an invalid statement.')
    if (!r.id) r.id = uid('row')
    if (typeof r.id !== 'string' || seen.has(r.id)) throw new Error('Statement IDs must be unique. Your current work is unchanged.')
    seen.add(r.id)
    r.text = text(r.text, 'Statement')
    r.assumption = text(r.assumption, 'Assumption')
    r.priority = !!r.priority
    r.statementId = r.statementId == null ? null : text(r.statementId, 'Statement reference')
    if (r.indicators == null) r.indicators = []
    if (!Array.isArray(r.indicators)) throw new Error('Indicators must be a list.')
    if (r.from == null) r.from = []
    if (!Array.isArray(r.from) || r.from.some(id => typeof id !== 'string')) throw new Error('Connections must be a list of statement IDs.')
    if (!r.unresolvedFrom) r.unresolvedFrom = []
    if (!Array.isArray(r.unresolvedFrom) || r.unresolvedFrom.some(id => typeof id !== 'string')) throw new Error('Unresolved connections are not in the right format.')
    if (!PRESETS.some(p=>p.levels.some(l=>l.id===r.levelId))) throw new Error('This file contains an unknown statement level. Your current work is unchanged.')
    const oldLevel = r.levelId
    r.levelId = mapLevelId(r.levelId, preset)
    if (oldLevel !== r.levelId && typeof oldLevel === 'string' && !r.origLevelId) r.origLevelId = oldLevel
    if (typeof r.origLevelId !== 'string') delete r.origLevelId
    for (const ind of r.indicators) {
      if (!ind || typeof ind !== 'object' || Array.isArray(ind)) throw new Error('This file contains an invalid indicator.')
      for (const key of ['statement','definition','dataSource','collectionMethod','origin','notes']) ind[key] = text(ind[key], 'Indicator ' + key)
      for (const key of ['baseline','target','frequency']) {
        if (typeof ind[key] === 'number' && Number.isFinite(ind[key])) ind[key] = String(ind[key])
        ind[key] = text(ind[key], 'Indicator ' + key)
      }
      if (ind.sourceId != null && typeof ind.sourceId !== 'string') throw new Error('Indicator reference must be text.')
      migrateInstance(ind)
    }
  }
  for (const r of m.rows) {
    const all = [...new Set([...r.from, ...r.unresolvedFrom])]
    r.from = all.filter(id => seen.has(id) && id !== r.id && rowOrder(m.rows.find(p => p.id === id),m) < rowOrder(r,m))
    r.unresolvedFrom = all.filter(id => !r.from.includes(id))
  }
  if (m.edited == null) m.edited = !isUntouchedTemplate(m)
  // Older engines sometimes created automatic links. Preserve them honestly.
  if (m.connectionOrigin == null) m.connectionOrigin = m.rows.some(r => r.from.length) ? 'legacy-review' : 'explicit'
  m.schemaVersion = SCHEMA_VERSION
  return m
}
// Dataset identity survives four/five-level presentation changes.
export function rowOrder(row, model = state.model) {
  const original = row && row.origLevelId
  const id = /^L[1-5]$/.test(original || '') ? original : row && row.levelId
  if (/^L[1-5]$/.test(id || '')) return Number(id.slice(1))
  const level = levelsOf(model?.presetId).find(l => l.id === id)
  return Number(level?.dataLevelIds[0]?.slice(1)) || 0
}
// A stored model that is a template exactly as it ships: same title, same
// statements, same indicators, nothing filled in, starred or renamed.
function isUntouchedTemplate(m) {
  const ex = m.sourceId && EXAMPLE_MODELS.find((x) => x.id === m.sourceId)
  if (!ex || m.title !== ex.title || ex.rows.length !== m.rows.length) return false
  if (Object.keys(m.labelOverrides || {}).length) return false
  return m.rows.every((r) => {
    const x = ex.rows.find((y) => y.text === r.text)
    return (
      !!x &&
      !r.priority &&
      (r.assumption || '') === (x.assumption || '') &&
      (x.indicatorIds || []).length === (r.indicators || []).length &&
      (r.indicators || []).every((i) => i.sourceId && !i.priority && !i.baseline && !i.target && !i.frequency && i.collectsToday == null)
    )
  })
}

// Real work in a model: a title, any statement, assumption or indicator, or a
// renamed level. An empty model (a guide left at step one) is not work.
function hasWork(m) {
  if (!m) return false
  return !!(
    (m.title && m.title !== 'Untitled program') ||
    m.rows.some((r) => r.text.trim() || (r.assumption || '').trim() || r.indicators.length) ||
    Object.keys(m.labelOverrides || {}).length || Object.values(m.drafts || {}).some(v => String(v).trim()) || Object.values(m.draftAssumptions || {}).some(v => String(v).trim())
  )
}

function migrateInstance(ind) {
  ind.id ||= uid('ind')
  if (ind.notes == null) ind.notes = ''
  if (ind.sourceId && !ind.original) {
    const src = indicatorById(ind.sourceId)
    ind.original = src ? { sourceId: src.id, statement: src.statement, definition: src.definition || '', dataSource: src.dataSource || '', collectionMethod: src.collectionMethod || '', origin: src.origin || '' } : { sourceId: ind.sourceId, statement: ind.statement || '', definition: ind.definition || '', dataSource: ind.dataSource || '', collectionMethod: ind.collectionMethod || '', origin: ind.origin || '' }
  }
  if (ind.statement == null) ind.statement = ''
  if (ind.definition == null) ind.definition = ''
  if (ind.dataSource == null) ind.dataSource = ''
  if (ind.collectionMethod == null) ind.collectionMethod = ''
  if (ind.origin == null) ind.origin = ''
  if (!('collectsToday' in ind)) ind.collectsToday = null
  ind.needsNewData = ind.collectsToday === 'not_yet' || ind.collectsToday === 'not_sure'
  if (ind.baseline == null) ind.baseline = ''
  if (ind.target == null) ind.target = ''
  if (ind.frequency == null) ind.frequency = ''
  ind.priority = !!ind.priority
  refreshIndicatorOrigin(ind)
  return ind
}
function refreshIndicatorOrigin(ind) {
  if (!ind.sourceId || !ind.original) return
  ind.edited = ['statement','definition','dataSource','collectionMethod'].some(k => String(ind[k] || '').trim() !== String(ind.original[k] || '').trim())
  ind.origin = ind.edited ? EDITED_ORIGIN : ind.original.origin || ''
}

// --- persistence ---
// Only a model the person has changed is kept. A template or blank model that is
// opened and left alone is never stored, so it never comes back as "a saved model
// from earlier" or asks before every other start.
// Whether the last attempt to write to the browser's storage failed (storage blocked
// or full). The top bar then says so instead of "Saved".
let saveFailed = false
let savedRecovery = null
export function getSavedRecovery() { return savedRecovery }
export function replaceUnreadableSaved() { savedRecovery = null; write(); emit() }
let lastSavedAt = null
let writeTimer = null
function write() {
  clearTimeout(writeTimer)
  writeTimer = null
  if (savedRecovery || (typeof tabConflict !== 'undefined' && tabConflict)) { saveFailed = true; showSaveStatus(); return }
  try {
    if (state.model && state.model.edited && hasWork(state.model)) localStorage.setItem(KEY, JSON.stringify(state.model))
    else if (state.model) localStorage.removeItem(KEY)
    saveFailed = false
    if (isSaved()) lastSavedAt = new Date()
  } catch (e) {
    /* storage unavailable or full; the app still works in memory, and the top bar says so */
    saveFailed = true
  }
  showSaveStatus()
}
// What the top bar says about saving.
export function saveStatusText() {
  if (writeTimer) return '◌ Autosaving…'
  if (saveFailed) return '! Changes Not Saved'
  return isSaved() ? '✓ Changes Saved' : '✓ Autosaving On'
}

export function storageFailed() {
  return saveFailed
}
// Keep the top bar's words in step with the last write, wherever it is drawn.
function showSaveStatus() {
  if (typeof document === 'undefined') return
  const el = document.querySelector('[data-role="save"]')
  if (!el) return
  el.textContent = saveStatusText()
  el.classList.toggle('fail', saveFailed)
  el.classList.toggle('saved', !saveFailed && !writeTimer && isSaved())
  el.classList.toggle('saving', !!writeTimer)
  const notice = document.querySelector('[data-storage-notice]')
  if (notice) notice.hidden = !saveFailed
}
// Every change the person makes goes through here.
function persist() {
  if (state.model) state.model.edited = true
  write()
}
// Typing: a key press marks the work as changed at once, but the (large) model is
// written to storage once typing pauses, so a big model does not lag behind the
// keys. The pending write is also flushed when the page is hidden or closed.
const TYPING_PAUSE_MS = 400
function persistSoon() {
  if (state.model) state.model.edited = true
  clearTimeout(writeTimer)
  writeTimer = setTimeout(write, TYPING_PAUSE_MS)
  showSaveStatus()
}
export function flushPendingWrite() {
  if (writeTimer) write()
}
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flushPendingWrite)
  window.addEventListener('beforeunload', flushPendingWrite)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushPendingWrite()
  })
}
export function save() {
  persist()
  emit()
}
// Choices that set a model up (program area, ladder in the guide's first step)
// are kept with the model but do not by themselves make it the person's work.
function keep() {
  write()
}
// Whether the header can honestly say "Saved".
export function isSaved() {
  if (saveFailed) return false
  return !!(state.model && state.model.edited && hasWork(state.model))
}
// A fresh model from a start action: shown, but not yet the person's work.
function begin(m, view) {
  state.model = m
  state.selectedRowId = null
  state.drawer = false
  write()
  setView(view)
}
// Only real work counts as a saved model: an untouched template or an empty
// guide stored by an earlier version is ignored (and cleared) rather than offered.
export function hasSaved() {
  let raw
  try { raw = localStorage.getItem(KEY) } catch { saveFailed = true; return false }
  if (!raw) return false
  try {
    const m = migrateModel(JSON.parse(raw))
    if (!m) throw new Error('Invalid autosave')
    return !!(m.edited && hasWork(m))
  } catch {
    // Preserve unreadable work until the person explicitly replaces it.
    savedRecovery = { raw }
    saveFailed = true
    return false
  }
}
export function loadSaved() {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const m = migrateModel(JSON.parse(raw))
      if (m) {
        state.model = m
        persist() // write the migrated shape back so storage upgrades immediately
        return true
      }
    }
  } catch (e) {
    /* ignore */
  }
  return false
}
export function resumeSaved() {
  // Resuming only replaces an OPEN model; loading your own saved work is never
  // the destructive act, so no prompt fires from the empty state.
  if (
    modelHasContent() &&
    !window.confirm('Replace the model you are working on with your saved model?')
  )
    return
  if (loadSaved()) {
    state.drawer = false
    // A guided build in flight resumes in the guide, not the workbench.
    setView(state.model.guided ? 'guided' : 'builder')
  }
}
export function clearProject() {
  if (
    modelHasContent() &&
    !window.confirm('Start over? This deletes the model you are working on. Save it to a file first if you want to keep it.')
  )
    return
  clearTimeout(writeTimer)
  writeTimer = null
  try {
    localStorage.removeItem(KEY)
  } catch (e) {
    /* ignore */
  }
  // Statements kept with "Add + save" belong to the person, not the model. On a
  // shared computer the next person would meet them in the ready-made lists, so
  // Start over offers to clear them too.
  const bank = getUserBank().length
  if (
    bank &&
    window.confirm(
      `You also saved ${bank} statement${bank > 1 ? 's' : ''} of your own to the ready-made lists on this computer. Delete ${
        bank > 1 ? 'them' : 'it'
      } as well? Press OK to delete, or Cancel to keep ${bank > 1 ? 'them' : 'it'} (${bank > 1 ? 'they stay' : 'it stays'} marked "Yours").`
    )
  )
    clearUserBank()
  state.model = null
  state.selectedRowId = null
  state.drawer = false
  setView('landing')
}

// A model is worth a confirm only when the person has changed it. An untouched
// template has text in every row, but none of it is their work yet.
export function modelHasContent() {
  const m = state.model
  return !!(m && m.edited && hasWork(m))
}
// Every on-ramp that replaces the open model asks first. Returns true to proceed.
// After a reload no model is OPEN but a saved one may still exist in storage;
// starting fresh would silently overwrite it, so that path asks too.
function confirmDiscard() {
  if (modelHasContent()) {
    return window.confirm('Replace the model you are working on? Your current model will be discarded. Save it to a file first if you want to keep it.')
  }
  if (!state.model && hasSaved()) {
    return window.confirm('You have a saved model from earlier. Starting something new will replace it. To keep it, cancel and choose "Resume your saved model" instead. Replace it?')
  }
  return true
}

// --- model construction ---
export function instanceFromRef(id) {
  const ind = indicatorById(id)
  if (!ind) return null
  return migrateInstance({
    sourceId: ind.id,
    statement: ind.statement,
    definition: ind.definition || '',
    dataSource: ind.dataSource || '',
    collectionMethod: ind.collectionMethod || '',
    origin: ind.origin || '',
  })
}
export function blankIndicatorInstance() {
  return migrateInstance({ sourceId: null })
}

function newModel(presetId, extra) {
  return migrateModel({
    schemaVersion: SCHEMA_VERSION,
    id: uid('proj'),
    title: 'Untitled program',
    sector: '',
    presetId: presetId || DEFAULT_PRESET_ID,
    labelOverrides: {},
    rows: [],
    edited: false,
    ...extra,
  })
}

// Where parentage is unambiguous, capture it: every row whose previous level
// holds exactly one non-empty row links to that row. Multi-parent shapes are
// left for the editor's "feeds into" picker rather than guessed.
export function autoChainRows(m) { return m }

export function startBlank(presetId) {
  if (!confirmDiscard()) return
  const m = newModel(presetId)
  m.rows = levelsOf(m.presetId).map((l) => ({
    id: uid('row'),
    levelId: l.id,
    text: '',
    assumption: '',
    priority: false,
    statementId: null,
    from: [],
    indicators: [],
  }))
  begin(m, 'builder')
}

export function startFromTemplate(example, presetId, skipConfirm = false) {
  if (!skipConfirm && !confirmDiscard()) return
  state.selectedRowId = null
  // Example rows may carry authored parentage (from: example row ids); translate
  // those links onto the freshly minted row ids so the diagram inherits the
  // template's real chain instead of falling back to inferred lines.
  const idMap = new Map(example.rows.map((r) => [r.id, uid('row')]))
  const templatePreset = presetById(presetId || DEFAULT_PRESET_ID)
  // Built as a full object then migrated, so a non-default preset re-homes the
  // template's L1-L5 rows by meaning instead of stranding them.
  const m = migrateModel({
    schemaVersion: SCHEMA_VERSION,
    id: uid('proj'),
    title: example.title,
    sector: example.sector || '',
    presetId: templatePreset.id,
    labelOverrides: {},
    // FX-03: a chosen example is the person's work from the start, so autosave keeps it.
    edited: true,
    sourceId: example.id,
    connectionOrigin: 'template',
    rows: example.rows.map((r) => ({
      id: idMap.get(r.id),
      levelId: r.levelId,
      text: r.text,
      assumption: r.assumption || '',
      priority: false,
      statementId: r.id, // template rows keep their spine link for suggestions
      from: (r.from || []).map((f) => idMap.get(f)).filter(Boolean),
      indicators: allowsIndicators(mapLevelId(r.levelId, templatePreset), templatePreset.id)
        ? (r.indicatorIds || []).map(instanceFromRef).filter(Boolean)
        : [],
    })),
  })
  autoChainRows(m)
  begin(m, 'builder')
}

// Shared constructor for on-ramps: assemble row specs
// ({ levelId, text, assumption?, statementId?, priority?, indicatorIds? }) and
// hand off to the builder.
export function startFromRows(title, rowSpecs, opts) {
  if (!confirmDiscard()) return
  const m = newModel(opts && opts.presetId)
  m.rows = (rowSpecs || []).map((rs) => ({
    id: uid('row'),
    levelId: rs.levelId,
    text: rs.text || '',
    assumption: rs.assumption || '',
    priority: !!rs.priority,
    statementId: rs.statementId || null,
    from: [],
    indicators: (rs.indicatorIds || []).map(instanceFromRef).filter(Boolean),
  }))
  m.title = title || 'Untitled program'
  m.sector = (opts && opts.sector) || ''
  migrateModel(m) // re-home rows if the chosen preset differs from the specs' levels
  autoChainRows(m)
  // Picking the statements is the person's own work, so it is kept.
  m.edited = true
  begin(m, 'builder')
}

// Guided mode: create the model at orientation so every later step autosaves.
export function startGuided() {
  if (!confirmDiscard()) return
  begin(newModel(DEFAULT_PRESET_ID, { guided: { step: 0 } }), 'guided')
}
export function setGuidedStep(step, indRow) {
  if (!state.model) return
  state.model.guided = { step, indRow: indRow || 0 }
  write()
  emit()
}
export function finishGuided() {
  if (state.model) delete state.model.guided
  state.selectedRowId = null
  keep()
  setView('builder')
}
// Orientation choices. Switching preset is safe while rows are empty; if rows
// exist they are re-homed by meaning (see mapLevelId), so a Goal stays a Goal
// and the two outcome levels fold into the single 4-level Outcome.
export function setModelPreset(presetId, skipConfirm = false) {
  const m = state.model
  if (!m || m.presetId === presetId || !presetById(presetId)) return
  const to = presetById(presetId)
  const from = presetById(m.presetId)
  // A level name the grantee chose carries over when the new ladder has a level
  // that means exactly the same thing (same dataset levels); a name for a level
  // that merges or splits goes back to the default, and the grantee is told.
  const same = (a, b) => a.dataLevelIds.slice().sort().join() === b.dataLevelIds.slice().sort().join()
  const carried = {}
  const dropped = []
  for (const [levelId, name] of Object.entries(m.labelOverrides || {})) {
    const old = from.levels.find((l) => l.id === levelId)
    const match = old && to.levels.find((l) => same(l, old))
    if (match) carried[match.id] = name
    else dropped.push(name)
  }
  // Folding onto a shorter ladder merges levels and cannot be un-merged by
  // switching back; with real rows on the board, that deserves a warning.
  const warnings = []
  if (to.levels.length < from.levels.length && m.rows.some((r) => r.text.trim()))
    warnings.push('Switching to fewer levels puts your short-term and longer-term outcomes together in one Outcome level. Switching back to five levels puts each statement back where it was. Statements you add in between go to Short-term outcome.')
  if (dropped.length)
    warnings.push(
      `Your level name${dropped.length > 1 ? 's' : ''} "${dropped.join('", "')}" ${
        dropped.length > 1 ? 'do' : 'does'
      } not fit the new ladder and will go back to the default. Your other level names stay.`
    )
  if (warnings.length && !skipConfirm && !window.confirm(warnings.join('\n\n') + '\n\nContinue?')) return
  for (const r of m.rows) {
    // A row that was folded onto a shorter ladder remembers the level it came from,
    // so going back to that ladder puts it back (and nothing else is guessed).
    if (r.origLevelId && to.levels.some((l) => l.id === r.origLevelId)) {
      r.levelId = r.origLevelId
      delete r.origLevelId
    } else {
      const next = mapLevelId(r.levelId, to)
      if (next !== r.levelId && !r.origLevelId) r.origLevelId = r.levelId
      r.levelId = next
    }
  }
  m.presetLabelOverrides ||= {}
  m.presetLabelOverrides[m.presetId] = { ...m.labelOverrides }
  m.presetId = presetId
  m.labelOverrides = { ...carried, ...(m.presetLabelOverrides[presetId] || {}) }
  // A ladder choice alone is set-up, not work; with work on the board it is kept.
  keep()
}
export function setSector(sector) {
  if (!state.model) return
  state.model.sector = sector || ''
  keep()
}

// Workspace navigation is separate from model content and the legacy guided flag.
export function startWorkspace() {
  const m = newModel(DEFAULT_PRESET_ID, { connectionOrigin: 'explicit', workspace: { view: 'build', mode: 'one', levelId: 'L1' }, drafts: {} })
  begin(m, 'build')
}
export function replaceProject(model) {
  const m = migrateModel(model)
  if (!m) throw new Error('Choose an editable model file, not a library file.')
  m.edited = true
  begin(m, 'build')
}
export function resetWorkspace(clearPersonal = false) {
  clearTimeout(writeTimer)
  writeTimer = null
  if (clearPersonal) clearUserBank()
  startWorkspace()
}
export function setWorkspace(values, quiet = false) {
  if (!state.model) return
  state.model.workspace = { ...(state.model.workspace || {}), ...values }
  keep()
  if (!quiet) emit()
}
export function setDraft(levelId, value) {
  state.model.drafts ||= {}
  state.model.drafts[levelId] = value
  persistSoon()
}
export function setDraftAssumption(levelId, value) {
  state.model.draftAssumptions ||= {}
  state.model.draftAssumptions[levelId] = value
  persistSoon()
}
export function commitDrafts(onlyLevel) {
  if (!state.model) return []
  const added = []
  for (const [id,value] of Object.entries(state.model.drafts || {})) {
    if (onlyLevel && id !== onlyLevel) continue
    if (!String(value).trim()) continue
    const levelId = mapLevelId(id, activePreset())
    const r = { id: uid('row'), levelId, text: value.trim(), assumption: state.model.draftAssumptions?.[id] || '', priority: false, statementId: null, from: [], indicators: [] }
    state.model.rows.push(r)
    state.model.drafts[id] = ''
    if (state.model.draftAssumptions) state.model.draftAssumptions[id] = ''
    added.push(r)
  }
  if (added.length) persist()
  return added
}
export function parseProjectText(text) {
  let data
  try { data = JSON.parse(text) } catch { throw new Error('This file could not be read as an editable model. Choose a model file (.json) saved by this tool. Your current work is unchanged.') }
  if (data && (Array.isArray(data.statements) || (!data.rows && Array.isArray(data.indicators)))) throw new Error('This is a library file. Choose an editable model file (.json).')
  const m = migrateModel(data)
  if (!m) throw new Error('That is not an editable model file. Your current work is unchanged.')
  return m
}
export function resolveMissingLink(rowId, missingId) {
  const r = findRow(rowId)
  if (!r) return
  r.unresolvedFrom = (r.unresolvedFrom || []).filter(id => id !== missingId)
  save()
}
export function setOtherSector(value) { if (state.model) { state.model.otherSector = value; persistSoon() } }
export function applyModelSettings(settings) {
  if (!state.model) return
  setModelPreset(settings.presetId, true)
  state.model.title = settings.title || 'Untitled program'
  state.model.sector = settings.sector || ''
  state.model.otherSector = settings.otherSector || ''
  state.model.labelOverrides = { ...settings.labelOverrides }
  save()
}
export function replaceIndicator(rowId, idx, instance, retainTracking = true) {
  const r = findRow(rowId)
  if (!r || !r.indicators[idx] || !instance) return
  const old = r.indicators[idx]
  instance.priority = old.priority
  if (retainTracking) for (const key of ['baseline','target','frequency','notes','collectsToday','needsNewData']) instance[key] = old[key]
  r.indicators[idx] = migrateInstance(instance)
  save()
}
// --- mutations ---
function findRow(rowId) {
  return state.model.rows.find((r) => r.id === rowId)
}
export function setTitle(title) {
  state.model.title = title
  persistSoon()
}
export function addRow(levelId, spec) {
  const row = {
    id: uid('row'),
    levelId,
    text: (spec && spec.text) || '',
    assumption: '',
    priority: false,
    statementId: (spec && spec.statementId) || null,
    from: (spec && spec.from) || [],
    indicators: [],
  }
  if (spec?.origLevelId && spec.origLevelId !== levelId) row.origLevelId = spec.origLevelId
  state.model.rows.push(row)
  save()
  return row
}
export function setRowText(rowId, text) {
  const r = findRow(rowId)
  if (r) {
    r.text = text
    persistSoon()
  }
}
export function setRowAssumption(rowId, v) {
  const r = findRow(rowId)
  if (r) {
    r.assumption = v
    persistSoon()
  }
}
// `quiet`: save the change but do not redraw the whole page; the caller updates the
// piece of the page that changed (a large model is slow to redraw on every click).
export function togglePriority(rowId, quiet) {
  const r = findRow(rowId)
  if (r) {
    r.priority = !r.priority
    if (quiet) persist()
    else save()
  }
}
// The focus prompt recommends one or two without blocking choices.
export function toggleIndicatorPriority(rowId, idx) {
  const r = findRow(rowId)
  const ind = r && r.indicators[idx]
  if (!ind) return
  ind.priority = !ind.priority
  save()
}
export function priorityCount(levelId) {
  if (!state.model) return 0
  return state.model.rows.filter((r) => r.levelId === levelId && r.priority).length
}
export function deleteRow(rowId) {
  state.model.rows = state.model.rows.filter((r) => r.id !== rowId)
  // Nothing may keep feeding from a deleted row.
  for (const r of state.model.rows) {
    if (r.from.includes(rowId)) r.from = r.from.filter((id) => id !== rowId)
  }
  save()
}
// Unambiguous parent for a new row at this level: the previous level's single
// non-empty row, if there is exactly one. Otherwise no link is guessed.
export function singleParentFor() { return [] }
// The editor's "feeds into" control: toggle a parent link on a row.
export function toggleRowLink(rowId, parentId) {
  const r = findRow(rowId)
  if (!r || rowId === parentId || !findRow(parentId) || rowOrder(findRow(parentId)) >= rowOrder(r)) return
  if (r.from.includes(parentId)) r.from = r.from.filter((id) => id !== parentId)
  else r.from.push(parentId)
  save()
}
export function moveRow(rowId, dir) {
  const rows = state.model.rows
  const r = findRow(rowId)
  if (!r) return
  const sameLevel = rows.filter((x) => x.levelId === r.levelId)
  const i = sameLevel.indexOf(r)
  const j = i + dir
  if (j < 0 || j >= sameLevel.length) return
  const a = rows.indexOf(sameLevel[i])
  const b = rows.indexOf(sameLevel[j])
  ;[rows[a], rows[b]] = [rows[b], rows[a]]
  save()
}
export function attachIndicatorInstance(rowId, instance) {
  const r = findRow(rowId)
  if (r && instance && allowsIndicators(r.levelId)) {
    r.indicators.push(instance)
    save()
    return r.indicators.length - 1
  }
  return -1
}
export function removeIndicator(rowId, idx) {
  const r = findRow(rowId)
  if (r) {
    r.indicators.splice(idx, 1)
    save()
  }
}
export function setIndicatorField(rowId, idx, field, value) {
  const r = findRow(rowId)
  if (r && r.indicators[idx]) {
    const ind = r.indicators[idx]
    ind[field] = value
    refreshIndicatorOrigin(ind)
    persistSoon()
  }
}
// The measurability self-report: the answer alone sets the flag, so no rating
// stands between the answer and the flag.
export function answerCollectsToday(rowId, idx, answer, quiet) {
  const r = findRow(rowId)
  const ind = r && r.indicators[idx]
  if (!ind) return
  ind.collectsToday = answer
  ind.needsNewData = answer === 'not_yet' || answer === 'not_sure'
  if (quiet) persist()
  else save()
}

// --- project import/export ---
export function exportProject() {
  commitDrafts()
  flushPendingWrite()
  const blob = new Blob([JSON.stringify(state.model, null, 2)], {
    type: 'application/json',
  })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filenameSlug(state.model.title) + '.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
export function filenameSlug(title) {
  return (
    (title || 'logic-model')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '') // Café -> Cafe, not Caf
      .replace(/[^a-z0-9]+/gi, '-')
      .replace(/^-+|-+$/g, '')
      .toLowerCase().slice(0,100) || 'logic-model'
  )
}
export async function importProject(file) {
  const model = parseProjectText(await file.text())
  if (!confirmDiscard()) return
  replaceProject(model)
}

// --- the same model open in two tabs -------------------------------------------
// Each tab keeps its own copy and writes the whole model, so a second tab would
// silently replace the first tab's changes. The browser tells every other tab when
// storage changes; this tab then asks which version to keep.
export let tabConflict = null
let dismissedTabValue = null
function onOtherTabSaved(e) {
  if (e.key !== KEY || !e.newValue || !state.model || e.newValue === dismissedTabValue) return
  let incoming
  try { incoming = migrateModel(JSON.parse(e.newValue)) } catch { return }
  if (!incoming) return
  clearTimeout(writeTimer)
  writeTimer = null
  tabConflict = { model: incoming, raw: e.newValue }
  saveFailed = true
  showSaveStatus()
  emit()
}
export function resolveTabConflict(load) {
  if (!tabConflict) return
  const pending = tabConflict
  tabConflict = null
  if (load) {
    state.model = pending.model
    state.selectedRowId = null
    dismissedTabValue = null
    write()
  } else {
    dismissedTabValue = pending.raw
    persist()
  }
  emit()
}
if (typeof window !== 'undefined') window.addEventListener('storage', onOtherTabSaved)
