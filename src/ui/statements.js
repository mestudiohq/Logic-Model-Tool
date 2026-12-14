import { levelsOf, DEFAULT_PRESET_ID, statementsForPresetLevel, COPY, getSectors } from '../data.js'
import { ICON } from './icons.js'
import { setView, startFromRows } from '../store.js'
import { escapeHtml, prettySlug } from '../util.js'

// On-ramp: builds a 5-level model from picked statements. The guided builder is
// where the ladder preset gets chosen; this quick path uses the default preset.
let selected = null // Set of "levelId::statementId"

export function openStatements() {
  selected = new Set()
  query = ''
  sectorFilter = ''
  levelFilter = ''
  onlySelected = false
  setView('statements')
}

export function closeStatements() {
  selected = null
  detachEsc()
  setView('landing')
}

// Esc closes the picker. One live listener at a time, detached on close.
let escHandler = null
function attachEsc() {
  detachEsc()
  escHandler = (e) => {
    if (e.key === 'Escape') closeStatements()
  }
  document.addEventListener('keydown', escHandler)
}
function detachEsc() {
  if (escHandler) {
    document.removeEventListener('keydown', escHandler)
    escHandler = null
  }
}

// Filters survive re-renders of the list (not of the panel), so search keeps focus.
let query = ''
let sectorFilter = ''
let levelFilter = ''
let onlySelected = false

// The picker is a panel on the right, with search and program-area
// and level filters like the indicator library, so a grantee can find statements
// among the 240+ rather than scroll one long list.
export function renderStatements(root) {
  if (!selected) selected = new Set()
  attachEsc()
  const levels = levelsOf(DEFAULT_PRESET_ID)
  const sectors = getSectors().map((x) => x.id)
  const chip = (attrName, value, current, label) =>
    `<button class="lib-chip ${current === value ? 'active' : ''}" data-${attrName}="${escapeHtml(value)}">${escapeHtml(label)}</button>`

  root.innerHTML = `
  <div class="view stmt-panel" role="dialog" aria-label="Pick ready-made statements">
    <header class="stmt-head">
      <div class="stmt-title-row">
        <h1>Pick ready-made statements</h1>
        <button class="icon-btn" data-act="cancel" title="Close" aria-label="Close">${ICON.x}</button>
      </div>
      <input class="lib-search" type="search" data-role="stmt-q" placeholder="Search statements…" value="${escapeHtml(query)}" />
      <div class="stmt-filter"><span class="stmt-filter-label">Program area</span>
        ${chip('sector', '', sectorFilter, 'All')}
        ${sectors.map((x) => chip('sector', x, sectorFilter, prettySlug(x))).join('')}
      </div>
      <div class="stmt-filter"><span class="stmt-filter-label">Level</span>
        ${chip('lvl', '', levelFilter, 'All')}
        ${levels.map((l) => chip('lvl', l.id, levelFilter, l.label)).join('')}
        <button class="lib-chip ${onlySelected ? 'active' : ''}" data-act="only-selected">Selected only</button>
      </div>
      <div class="stmt-count" data-role="stmt-count"></div>
    </header>
    <main class="stmt-body" data-role="stmt-list"></main>
    <footer class="app-footer stmt-foot">
      <button class="link-btn" data-act="cancel">Cancel</button>
      <button class="btn-primary" data-act="build" ${selected.size ? '' : 'disabled'}>Build from <span data-role="count">${selected.size}</span> <span data-role="noun">${selected.size === 1 ? 'statement' : 'statements'}</span></button>
    </footer>
  </div>`

  const view = root.firstElementChild
  const listEl = view.querySelector('[data-role="stmt-list"]')
  const countEl = view.querySelector('[data-role="stmt-count"]')
  let shown = 0
  const updateCount = () => {
    countEl.textContent = `Showing ${shown} statement${shown === 1 ? '' : 's'}${selected.size ? ` · ${selected.size} selected` : ''}`
  }
  // soft nudge: picking more outcome statements than the recommended max
  // shows the warning; nothing is blocked
  const updateNudges = () => {
    view.querySelectorAll('[data-nudge]').forEach((warn) => {
      const lvlId = warn.dataset.nudge
      const count = [...selected].filter((k) => k.startsWith(lvlId + '::')).length
      warn.hidden = count <= +warn.dataset.max
    })
  }
  const renderList = () => {
    const q = query.toLowerCase().trim()
    shown = 0
    listEl.innerHTML =
      levels
        .filter((lvl) => !levelFilter || lvl.id === levelFilter)
        .map((lvl) => {
          const items = statementsForPresetLevel(lvl, '').filter(
            (x) =>
              (!sectorFilter || x.sector === sectorFilter) &&
              (!q || x.text.toLowerCase().includes(q)) &&
              (!onlySelected || selected.has(lvl.id + '::' + x.id))
          )
          if (!items.length) return ''
          shown += items.length
          return `
        <section class="stmt-block">
          <h2 class="stmt-level">${escapeHtml(lvl.label)} <span class="stmt-level-n">${items.length}</span></h2>
          ${
            lvl.recommendedMax != null
              ? `<div class="g-nudge-warn" data-nudge="${lvl.id}" data-max="${lvl.recommendedMax}" hidden>${escapeHtml(
                  COPY.nudge.warning
                )}</div>`
              : ''
          }
          <div class="stmt-list">
            ${items
              .map((x) => {
                const key = lvl.id + '::' + x.id
                return `<label class="stmt-item">
                  <input type="checkbox" data-key="${escapeHtml(key)}" ${selected.has(key) ? 'checked' : ''} />
                  <span>${x.yours ? '<span class="ub-badge">Yours</span> ' : ''}${escapeHtml(x.text)}${
                    x.sector && !sectorFilter ? ` <span class="stmt-sector">${escapeHtml(prettySlug(x.sector))}</span>` : ''
                  }</span>
                </label>`
              })
              .join('')}
          </div>
        </section>`
        })
        .join('') || '<p class="stmt-empty">No statements match. Try a shorter search or another filter.</p>'
    updateCount()
    updateNudges()
  }
  renderList()
  const search = view.querySelector('[data-role="stmt-q"]')
  search.focus()
  search.addEventListener('input', () => {
    query = search.value
    renderList()
  })

  view.addEventListener('change', (e) => {
    const cb = e.target
    if (!cb.dataset.key) return
    if (cb.checked) selected.add(cb.dataset.key)
    else selected.delete(cb.dataset.key)
    view.querySelector('[data-role="count"]').textContent = selected.size
    view.querySelector('[data-role="noun"]').textContent = selected.size === 1 ? 'statement' : 'statements'
    view.querySelector('[data-act="build"]').disabled = !selected.size
    updateCount()
    updateNudges()
  })
  view.addEventListener('click', (e) => {
    const sec = e.target.closest('[data-sector]')
    const lv = e.target.closest('[data-lvl]')
    if (sec || lv) {
      if (sec) sectorFilter = sec.dataset.sector
      if (lv) levelFilter = lv.dataset.lvl
      view.querySelectorAll(sec ? '[data-sector]' : '[data-lvl]').forEach((b) => b.classList.toggle('active', b === (sec || lv)))
      renderList()
      return
    }
    const btn = e.target.closest('[data-act]')
    const act = btn && btn.dataset.act
    if (act === 'only-selected') {
      onlySelected = !onlySelected
      btn.classList.toggle('active', onlySelected)
      renderList()
    } else if (act === 'cancel') {
      closeStatements()
    } else if (act === 'build') {
      build(levels)
    }
  })
}

function build(levels) {
  const rowSpecs = []
  for (const lvl of levels) {
    for (const s of statementsForPresetLevel(lvl, '')) {
      if (selected.has(lvl.id + '::' + s.id)) {
        rowSpecs.push({
          levelId: lvl.id,
          text: s.text,
          statementId: s.id,
          indicatorIds: s.indicatorIds,
        })
      }
    }
  }
  selected = null
  detachEsc()
  if (!rowSpecs.length) {
    setView('landing')
    return
  }
  startFromRows('Untitled program', rowSpecs, { presetId: DEFAULT_PRESET_ID })
}
