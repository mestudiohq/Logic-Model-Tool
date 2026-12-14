import { ICON } from './icons.js'
import {
  COPY,
  PRESETS,
  statementsForPresetLevel,
  exampleModelForSector,
  getSectors,
  indicatorsForPresetLevel,
  suggestionsForStatement,
  sourceRank,
  alternativesFor,
  INDICATOR_MAX,
} from '../data.js'
import {
  state,
  activeLevels,
  activePreset,
  levelLabel,
  setLevelLabel,
  setTitle,
  setSector,
  setModelPreset,
  setGuidedStep,
  finishGuided,
  addRow,
  setRowText,
  deleteRow,
  togglePriority,
  priorityCount,
  attachIndicatorInstance,
  removeIndicator,
  instanceFromRef,
  blankIndicatorInstance,
  answerCollectsToday,
  singleParentFor,
} from '../store.js'
import { escapeHtml, attr } from '../util.js'
import { flashSave, collectsQuestion, sourceChips, levelNameSelect, warnIfTooLong } from './partials.js'
import { saveToUserBank } from '../userbank.js'

// Set when Next is pressed on orientation without a program area; cleared on
// pick. The step never advances silently into the wrong sector's content.
let needSector = false

// The guided educational mode: a stepper generated from the active preset, with
// a persistent mini ladder rail that fills in as the grantee commits statements.
// Steps: 0 orientation; 1..N one per preset level; N+1 indicators; N+2 review.
// The guide edits the same store model the workbench edits: one model, two views.

function guidedState() {
  const g = (state.model && state.model.guided) || { step: 0 }
  if (g.indRow == null) g.indRow = 0
  return g
}
function stepCount() {
  return activeLevels().length + 3 // orientation + levels + indicators + review
}
function sectorLabel(id) {
  return (id || '').replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase())
}

export function renderGuided(root) {
  const g = guidedState()
  const levels = activeLevels()
  const total = stepCount()
  const step = Math.min(g.step, total - 1)
  const indStep = levels.length + 1
  const reviewStep = levels.length + 2

  let pane
  if (step === 0) pane = renderOrientation()
  else if (step <= levels.length) pane = renderLevelStep(levels[step - 1], step)
  else if (step === indStep) pane = renderIndicatorStep(g)
  else pane = renderReview()

  root.innerHTML = `
    <div class="guided">
      <aside class="g-rail">${renderMiniLadder(levels, step)}</aside>
      <main class="g-main">
        <div class="g-progress">
          <span class="g-step-label">Step ${step + 1} of ${total}</span>
          <span class="g-bar"><span class="g-bar-fill" style="width:${Math.round(((step + 1) / total) * 100)}%"></span></span>
          <button class="link-btn" data-act="exit">${escapeHtml(COPY.guided.skipGuide)}</button>
        </div>
        ${pane}
        <div class="g-nav">
          ${step > 0 ? `<button class="btn-secondary" data-act="prev">Back</button>` : '<span></span>'}
          ${
            step === reviewStep
              ? `<button class="btn-primary" data-act="finish">${escapeHtml(COPY.guided.finish)}</button>`
              : `<button class="btn-primary" data-act="next">Next</button>`
          }
        </div>
      </main>
    </div>`
  wire(root, step, levels)
  root.querySelectorAll('.g-row-text').forEach(fitBox)
  applyPendingFocus(root)
}

// Every click that changes the page redraws it, which would leave the keyboard at
// the top of the page. The handler says where focus should land (a selector, or
// 'heading'); the redraw puts it there.
let pendingFocus = null
function applyPendingFocus(root) {
  const want = pendingFocus
  pendingFocus = null
  if (!want) return
  let el = null
  for (const sel of Array.isArray(want) ? want : [want]) {
    el = root.querySelector(sel === 'heading' ? '.g-h1' : sel)
    if (el && !el.disabled) break
    el = null
  }
  if (!el) return
  el.focus()
}

// --- mini ladder rail -------------------------------------------------------
function renderMiniLadder(levels, step) {
  const m = state.model
  const cells = levels
    .slice()
    .reverse()
    .map((lvl) => {
      const rows = m.rows.filter((r) => r.levelId === lvl.id && r.text.trim())
      const idx = levels.indexOf(lvl)
      const active = step === idx + 1
      return `
      <div class="g-cell ${active ? 'active' : ''} ${rows.length ? 'filled' : ''}">
        <div class="g-cell-label">${escapeHtml(levelLabel(lvl))}${
          rows.length ? ` <span class="g-cell-count">${rows.length}</span>` : ''
        }</div>
        ${rows
          .slice(0, 3)
          .map(
            (r) =>
              `<div class="g-cell-stmt">${r.priority ? ICON.star + ' ' : ''}${escapeHtml(
                r.text.length > 52 ? r.text.slice(0, 52) + '…' : r.text
              )}</div>`
          )
          .join('')}
        ${rows.length > 3 ? `<div class="g-cell-stmt muted">+ ${rows.length - 3} more</div>` : ''}
      </div>`
    })
    .join('<div class="g-rung"></div>')
  return `<div class="g-ladder-title">Your ladder</div>${cells}`
}

// --- step 0: orientation ----------------------------------------------------
function renderOrientation() {
  const m = state.model
  const o = COPY.orientation
  return `
    <h1 class="g-h1" tabindex="-1">${escapeHtml(o.title)}</h1>
    <div class="g-teach">${escapeHtml(o.teaching)}</div>
    <label class="g-field">
      <span class="g-label">${escapeHtml(o.titleLabel)}</span>
      <input class="g-input" data-role="title" value="${escapeHtml(m.title === 'Untitled program' ? '' : m.title)}" placeholder="${escapeHtml(o.titlePlaceholder)}" />
    </label>
    <div class="g-field">
      <span class="g-label">${escapeHtml(o.sectorLabel)}</span>
      <span class="g-help">${escapeHtml(o.sectorHelp)}</span>
      ${needSector ? `<div class="g-nudge-warn">${escapeHtml(COPY.guided.sectorRequired)}</div>` : ''}
      <div class="g-cards">
        ${getSectors()
          .map(
            (s) => `
          <button class="g-card ${m.sector === s.id ? 'selected' : ''}" data-sector="${escapeHtml(s.id)}">
            <span class="g-card-title">${escapeHtml(sectorLabel(s.id))}</span>
            <span class="g-card-sub">e.g. ${escapeHtml((s.exampleModel && s.exampleModel.title) || '')}</span>
          </button>`
          )
          .join('')}
      </div>
    </div>
    <div class="g-field">
      <span class="g-label">${escapeHtml(o.presetLabel)}</span>
      <span class="g-help">${escapeHtml(o.presetHelp)}</span>
      <div class="g-cards">
        ${PRESETS.map(
          (p) => `
          <button class="g-card ${state.model.presetId === p.id ? 'selected' : ''}" data-preset="${escapeHtml(p.id)}">
            <span class="g-card-title">${escapeHtml(p.name)}</span>
            <span class="g-card-sub">${escapeHtml(p.levels.map((l) => l.label).join(' / '))}</span>
            <span class="g-card-sub muted">${escapeHtml(p.tagline)}</span>
          </button>`
        ).join('')}
      </div>
    </div>
    ${renderLevelNames()}`
}

// Optional: the names the grantee's funder uses for the levels. Picked from the
// preset's common names; typed names live in the workbench. Kept open across
// re-renders once opened, and open by default when a name is already changed.
let namesOpen = false
function renderLevelNames() {
  const L = COPY.levelNames
  const levels = activeLevels()
  const changed = Object.keys(state.model.labelOverrides || {}).length > 0
  return `
    <details class="g-field g-names" data-role="names" ${namesOpen || changed ? 'open' : ''}>
      <summary class="g-label">${escapeHtml(L.orientationSummary)}</summary>
      <span class="g-help">${escapeHtml(L.orientationHelp)}</span>
      <div class="g-names-grid">
        ${levels
          .map(
            (l) => `<span class="g-names-level">${escapeHtml(l.label)}</span>${levelNameSelect(l, levelLabel(l))}`
          )
          .join('')}
      </div>
    </details>`
}

// --- level steps ------------------------------------------------------------
function renderLevelStep(lvl, step) {
  const m = state.model
  const levels = activeLevels()
  const isActivity = !lvl.allowIndicators
  const prev = levels[levels.indexOf(lvl) - 1]
  const prevRows = prev ? m.rows.filter((r) => r.levelId === prev.id && r.text.trim()) : []
  const rows = m.rows.filter((r) => r.levelId === lvl.id)
  const example = exampleModelForSector(m.sector)
  const exampleRows = example
    ? example.rows.filter((r) => lvl.dataLevelIds.includes(r.levelId) && r.text)
    : []
  const stmts = isActivity ? [] : statementsForPresetLevel(lvl, m.sector)
  const usedStmtIds = new Set(m.rows.map((r) => r.statementId).filter(Boolean))
  const nudge = lvl.recommendedMax != null
  const starred = priorityCount(lvl.id)

  return `
    <h1 class="g-h1" tabindex="-1">${escapeHtml(levelLabel(lvl))}</h1>
    <div class="g-teach">${escapeHtml(lvl.helpText)}</div>
    <div class="g-levelcard">
      <div class="g-def">${escapeHtml(lvl.definition)}</div>
      ${
        lvl.examples && lvl.examples.length
          ? `<div class="g-examples"><strong>Examples:</strong> ${lvl.examples
              .map((e) => escapeHtml(e))
              .join(' &middot; ')}</div>`
          : ''
      }
      ${(lvl.commonMistakes || [])
        .map((c) => `<div class="g-mistake"><strong>Watch out:</strong> ${escapeHtml(c)}</div>`)
        .join('')}
    </div>
    ${
      prev && prevRows.length && prev.soThatPrompt
        ? `<div class="g-sothat">
            <div class="g-sothat-head">${escapeHtml(COPY.guided.soThatIntro)}</div>
            ${prevRows
              .slice(0, 3)
              .map((r) => `<div class="g-sothat-row">"${escapeHtml(r.text)}"</div>`)
              .join('')}
            <div class="g-sothat-prompt">${escapeHtml(prev.soThatPrompt)}</div>
          </div>`
        : ''
    }
    ${
      exampleRows.length
        ? `<div class="g-example-thread">
            <span class="g-ex-label">${escapeHtml(COPY.guided.workedExampleLabel)} (${escapeHtml(
              example.title
            )})</span>
            ${exampleRows.map((r) => `<div class="g-ex-row">${escapeHtml(r.text)}</div>`).join('')}
          </div>`
        : ''
    }

    <div class="g-yours">
      <div class="g-label">Your ${escapeHtml(levelLabel(lvl).toLowerCase())} statements</div>
      ${
        nudge
          ? `<div class="g-star-hint">${escapeHtml(COPY.nudge.starHint)}</div>${
              starred > lvl.recommendedMax
                ? `<div class="g-nudge-warn">${escapeHtml(COPY.nudge.warning)}</div>`
                : ''
            }`
          : ''
      }
      ${rows
        .map(
          (r) => `
        <div class="g-row">
          ${
            nudge
              ? `<button class="g-star ${r.priority ? 'on' : ''}" data-star="${attr(r.id)}" title="${escapeHtml(
                  COPY.nudge.starLabel
                )}">${ICON.star}</button>`
              : ''
          }
          <textarea class="g-row-text" data-rowtext="${attr(r.id)}" rows="1">${escapeHtml(r.text)}</textarea>
          <button class="icon-btn danger" data-del="${attr(r.id)}" title="Remove" aria-label="Remove">${ICON.x}</button>
        </div>`
        )
        .join('')}
      ${
        isActivity
          ? `<div class="g-add"><input class="g-input" data-role="custom" placeholder="Add an activity and press Enter" /><button class="btn-secondary" data-act="add-custom">Add</button><button class="btn-secondary" data-act="add-custom-save" title="${escapeHtml(COPY.guided.saveBankTitle)}">${ICON.star} Add + save</button></div>
             <p class="g-hint">${escapeHtml(COPY.guided.activityHint)}</p>`
          : `<div class="g-add"><input class="g-input" data-role="custom" placeholder="Write your own and press Enter" /><button class="btn-secondary" data-act="add-custom">Add</button><button class="btn-secondary" data-act="add-custom-save" title="${escapeHtml(COPY.guided.saveBankTitle)}">${ICON.star} Add + save</button></div>
             <p class="g-hint">${escapeHtml(COPY.guided.pickHint)}</p>`
      }
    </div>
    ${
      stmts.length
        ? `<div class="g-stmts">
            <div class="g-label">Ready-made statements${m.sector ? ' for ' + escapeHtml(sectorLabel(m.sector)) : ''}</div>
            <p class="g-hint">${escapeHtml(COPY.guided.statementsHint)}</p>
            <div class="g-chips">
              ${stmts
                .slice(0, 10)
                .map((s) => {
                  // Statements from other program areas stay available but are
                  // labeled, so nobody adopts one thinking it is theirs.
                  const off = m.sector && s.sector && s.sector !== m.sector
                  return `<button class="g-chip ${usedStmtIds.has(s.id) ? 'used' : ''}" data-stmt="${escapeHtml(
                    s.id
                  )}" data-level="${attr(lvl.id)}" ${usedStmtIds.has(s.id) ? 'disabled' : ''}>${escapeHtml(s.text)}${
                    s.yours ? `<span class="g-chip-off">&middot; Yours</span>` : ''
                  }${off && !s.yours ? `<span class="g-chip-off">&middot; ${escapeHtml(sectorLabel(s.sector))}</span>` : ''}</button>`
                })
                .join('')}
            </div>
          </div>`
        : ''
    }`
}

// --- indicators step --------------------------------------------------------
export function indicatorQueue() {
  const m = state.model
  const levels = activeLevels()
  const maxOrder = Math.max(...levels.map((l) => l.order))
  const entries = []
  for (const r of m.rows) {
    const lvl = levels.find((l) => l.id === r.levelId)
    if (!lvl || !lvl.allowIndicators || !r.text.trim()) continue
    let rank
    if (lvl.recommendedMax != null) rank = r.priority ? 0 : 1
    else if (lvl.order === maxOrder) rank = 3
    else rank = 2
    entries.push({ row: r, lvl, rank })
  }
  return entries.sort((a, b) => a.rank - b.rank)
}

function suggestionPool(row, lvl) {
  const m = state.model
  // Spine suggestions first (MATCH before PARTIAL, closest data first), then the
  // level library pool as fallback, deduped. With a sector chosen the fallback
  // stays in-sector; the full cross-sector library remains available in the
  // workbench's docked panel.
  const spine = suggestionsForStatement(row.statementId)
  const seen = new Set(spine.map((s) => s.indicator.id))
  const fallback = indicatorsForPresetLevel(lvl)
    .filter((i) => !seen.has(i.id) && (!m.sector || i.sector === m.sector))
    .sort((a, b) => sourceRank(a.dataSource) - sourceRank(b.dataSource))
    .map((i) => ({ indicator: i, verdict: null }))
  return spine.concat(fallback)
}

function renderIndicatorStep(g) {
  const queue = indicatorQueue()
  if (!queue.length) {
    return `
      <h1 class="g-h1" tabindex="-1">Indicators</h1>
      <div class="g-teach">${escapeHtml(COPY.guided.indicatorsTeaching)}</div>
      <p class="g-hint">No statements yet. Go back and add outputs or outcomes first, or press Next to review.</p>`
  }
  const i = Math.min(g.indRow, queue.length - 1)
  const { row, lvl } = queue[i]
  const pool = suggestionPool(row, lvl).slice(0, 6)
  const pending = row.indicators.findIndex((ind) => ind.collectsToday === null && ind.sourceId)

  return `
    <h1 class="g-h1" tabindex="-1">Indicators</h1>
    <div class="g-teach">${escapeHtml(COPY.guided.indicatorsTeaching)}</div>
    <div class="g-ind-focus">
      <div class="g-ind-pos">Statement ${i + 1} of ${queue.length} &middot; ${escapeHtml(levelLabel(lvl))}${
        row.priority ? ' &middot; ' + ICON.star + ' priority' : ''
      }</div>
      <div class="g-ind-stmt">"${escapeHtml(row.text)}"</div>

      ${row.indicators
        .map((ind, idx) => renderAttached(row, ind, idx, pool))
        .join('')}
      ${
        row.indicators.length > INDICATOR_MAX
          ? `<div class="g-nudge-warn">${escapeHtml(COPY.nudge.indicatorWarning)}</div>`
          : ''
      }

      <div class="g-label" style="margin-top:10px">Suggested indicators</div>
      <div class="g-star-hint">${escapeHtml(COPY.nudge.indicatorHint)}</div>
      <p class="g-hint">${escapeHtml(COPY.guided.indicatorsHint)}</p>
      ${pool.map((s) => renderSuggestion(row, s, pending)).join('') || '<p class="g-hint">No matching indicators in the library. You can write your own below.</p>'}
      <div class="g-add" style="margin-top:8px">
        <input class="g-input" data-role="custom-ind" placeholder="Write your own indicator and press Enter" />
        <button class="btn-secondary" data-act="add-custom-ind" data-row="${attr(row.id)}">Add</button>
      </div>
    </div>
    <div class="g-ind-nav">
      <button class="btn-secondary" data-act="ind-prev" ${i === 0 ? 'disabled' : ''}>Previous statement</button>
      <button class="btn-secondary" data-act="ind-next">${i === queue.length - 1 ? 'Done with indicators' : 'Next statement'}</button>
    </div>`
}

function renderSuggestion(row, s, pendingIdx) {
  const ind = s.indicator
  const isAttached = row.indicators.some((i) => i.sourceId === ind.id)
  const disabled = isAttached
    ? 'disabled title="Already added to this statement"'
    : pendingIdx >= 0
      ? 'disabled title="Answer the question above first"'
      : ''
  return `
    <div class="g-sugg${isAttached ? ' attached' : ''}">
      <div class="g-sugg-main">
        <div class="g-sugg-stmt">${escapeHtml(ind.statement)}</div>
        <div class="g-sugg-meta">
          ${sourceChips(ind.dataSource, ind.collectionMethod)}
          ${s.verdict === 'MATCH' ? '<span class="g-match">Suggested match</span>' : ''}
        </div>
      </div>
      <button class="lib-attach" data-attach-ind="${escapeHtml(ind.id)}" data-row="${attr(row.id)}" ${disabled}>${isAttached ? 'Added' : 'Attach'}</button>
    </div>`
}

function renderAttached(row, ind, idx, pool) {
  const needsAnswer = ind.collectsToday === null
  const flagged = ind.needsNewData
  // Alternatives: this statement's other suggestions first, then the same level in
  // the same sector, since most statements carry a single suggestion.
  const alternatives = flagged ? alternativesFor(row.statementId, row) : []
  return `
    <div class="g-attached ${flagged ? 'flagged' : ''}">
      <div class="g-att-head">
        <span class="g-att-stmt">${escapeHtml(ind.statement)}</span>
        <button class="icon-btn danger" data-detach="${idx}" data-row="${attr(row.id)}" title="Remove" aria-label="Remove">${ICON.x}</button>
      </div>
      ${
        ind.dataSource || flagged
          ? `<div class="g-sugg-meta">${sourceChips(ind.dataSource, ind.collectionMethod)}${
              flagged ? `<span class="flag-chip">${escapeHtml(COPY.measurability.flagChip)}</span>` : ''
            }</div>`
          : ''
      }
      ${needsAnswer ? collectsQuestion(row.id, idx) : ''}
      ${
        flagged
          ? `<div class="g-flag-explain">${escapeHtml(COPY.measurability.flagExplain)}${
              alternatives.length ? ' ' + escapeHtml(COPY.measurability.flagSwapHint) : ''
            }</div>
             ${
               alternatives.length
                 ? `<div class="g-label">${escapeHtml(COPY.measurability.alternativesLabel)}</div>
                    ${alternatives
                      .map(
                        (alt) => `
                      <div class="g-sugg alt">
                        <div class="g-sugg-main">
                          <div class="g-sugg-stmt">${escapeHtml(alt.statement)}</div>
                          <div class="g-sugg-meta">${sourceChips(alt.dataSource, alt.collectionMethod)}</div>
                        </div>
                        <button class="lib-attach" data-swap-ind="${escapeHtml(alt.id)}" data-row="${attr(row.id)}" data-old="${idx}">Swap</button>
                      </div>`
                      )
                      .join('')}`
                 : `<div class="g-flag-explain">${escapeHtml(COPY.measurability.noAlternative)}</div>`
             }`
          : ''
      }
    </div>`
}

// --- review step ------------------------------------------------------------
function renderReview() {
  const m = state.model
  const levels = activeLevels()
  return `
    <h1 class="g-h1" tabindex="-1">Review your logic model</h1>
    <div class="g-teach">${escapeHtml(COPY.guided.reviewTeaching)}</div>
    ${levels
      .slice()
      .reverse()
      .map((lvl) => {
        const rows = m.rows.filter((r) => r.levelId === lvl.id && r.text.trim())
        const sorted = rows.slice().sort((a, b) => (b.priority ? 1 : 0) - (a.priority ? 1 : 0))
        return `
        <div class="g-review-level">
          <div class="g-review-label">${escapeHtml(levelLabel(lvl))}</div>
          ${
            sorted
              .map(
                (r) => `
            <div class="g-review-row ${r.priority ? 'priority' : ''}">
              ${r.priority ? '<span class="g-review-star">' + ICON.star + '</span>' : ''}${escapeHtml(r.text)}
              ${
                r.indicators.length
                  ? `<span class="g-review-inds">${r.indicators.length} indicator${r.indicators.length > 1 ? 's' : ''}${
                      r.indicators.some((i) => i.needsNewData) ? ' &middot; needs new data' : ''
                    }</span>`
                  : ''
              }
            </div>`
              )
              .join('') || '<div class="g-review-row muted">Nothing here yet.</div>'
          }
        </div>`
      })
      .join('')}`
}

// --- wiring -----------------------------------------------------------------
// Statement boxes grow to show every line, so a long statement is never cut off
// (a phone wraps even short ones).
function fitBox(t) {
  t.style.height = 'auto'
  t.style.height = t.scrollHeight + 2 + 'px'
}

function wire(root, step, levels) {
  const g = guidedState()
  const indStep = levels.length + 1

  root.addEventListener('input', (e) => {
    const t = e.target
    if (t.dataset.role === 'title') setTitle(t.value || 'Untitled program')
    else if (t.dataset.rowtext) {
      setRowText(t.dataset.rowtext, t.value)
      fitBox(t)
    } else return
    flashSave()
    warnIfTooLong(t)
  })

  root.addEventListener('change', (e) => {
    const t = e.target
    if (t.dataset.role !== 'level-name-pick') return
    setLevelLabel(t.dataset.level, t.value)
    setGuidedStep(step) // re-render: the mini ladder and headings take the name
  })
  const names = root.querySelector('[data-role="names"]')
  if (names) names.addEventListener('toggle', () => (namesOpen = names.open))

  root.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return
    const t = e.target
    if (t.dataset.role === 'custom') {
      e.preventDefault()
      pendingFocus = '[data-role="custom"]'
      addCustomRow(root, step, levels)
    } else if (t.dataset.role === 'custom-ind') {
      e.preventDefault()
      pendingFocus = '[data-role="custom-ind"]'
      addCustomIndicator(root)
    }
  })

  root.addEventListener('click', (e) => {
    const el = e.target.closest('button')
    if (!el) return
    const act = el.dataset.act

    if (act === 'exit') {
      finishGuided()
    } else if (act === 'prev') {
      keepTyped(root, step, levels)
      pendingFocus = 'heading'
      setGuidedStep(step - 1)
    } else if (act === 'next') {
      if (step === 0 && !state.model.sector) {
        // Ask for the one choice everything downstream depends on, rather than
        // silently defaulting into the wrong sector's content.
        needSector = true
        pendingFocus = '.g-card'
        setGuidedStep(0)
        return
      }
      keepTyped(root, step, levels)
      pendingFocus = 'heading'
      setGuidedStep(step + 1)
    } else if (act === 'finish') {
      finishGuided()
    } else if (act === 'add-custom') {
      pendingFocus = '[data-role="custom"]'
      addCustomRow(root, step, levels)
    } else if (act === 'add-custom-save') {
      pendingFocus = '[data-role="custom"]'
      addCustomRow(root, step, levels, true)
    } else if (act === 'add-custom-ind') {
      pendingFocus = '[data-role="custom-ind"]'
      addCustomIndicator(root)
    } else if (act === 'ind-prev') {
      keepTyped(root, step, levels)
      pendingFocus = 'heading'
      setGuidedStep(step, Math.max(0, g.indRow - 1))
    } else if (act === 'ind-next') {
      keepTyped(root, step, levels)
      pendingFocus = 'heading'
      const queue = indicatorQueue()
      if (g.indRow >= queue.length - 1) setGuidedStep(step + 1)
      else setGuidedStep(step, g.indRow + 1)
    } else if (el.dataset.sector) {
      needSector = false
      setSector(el.dataset.sector)
      pendingFocus = `[data-sector="${CSS.escape(el.dataset.sector)}"]`
      setGuidedStep(step) // re-render with selection
    } else if (el.dataset.preset) {
      setModelPreset(el.dataset.preset)
      pendingFocus = `[data-preset="${CSS.escape(el.dataset.preset)}"]`
      setGuidedStep(step)
    } else if (el.dataset.stmt) {
      const lvl = levels.find((l) => l.id === el.dataset.level)
      const s = statementsForPresetLevel(lvl, state.model.sector).find(
        (x) => x.id === el.dataset.stmt
      )
      // Parentage captured when unambiguous, so the diagram draws real links.
      pendingFocus = '[data-role="custom"]'
      if (s) addRow(lvl.id, { text: s.text, statementId: s.id, from: singleParentFor(lvl.id) })
    } else if (el.dataset.star) {
      pendingFocus = `[data-star="${CSS.escape(el.dataset.star)}"]`
      togglePriority(el.dataset.star)
    } else if (el.dataset.del) {
      pendingFocus = '[data-role="custom"]'
      deleteRow(el.dataset.del)
    } else if (el.dataset.attachInd) {
      // The question about the new indicator comes next.
      pendingFocus = ['.g-collect-q .g-ans', '[data-role="custom-ind"]']
      attachIndicatorInstance(el.dataset.row, instanceFromRef(el.dataset.attachInd))
    } else if (el.dataset.detach != null && el.dataset.row) {
      pendingFocus = '[data-role="custom-ind"]'
      removeIndicator(el.dataset.row, +el.dataset.detach)
    } else if (el.dataset.answer) {
      // On to the next thing to do: a swap if one is offered, else the next
      // suggestion to attach, else the next statement.
      pendingFocus = ['.g-sugg.alt .lib-attach', '.g-sugg:not(.attached) .lib-attach', '[data-act="ind-next"]']
      answerCollectsToday(el.dataset.row, +el.dataset.ind, el.dataset.answer)
    } else if (el.dataset.swapInd) {
      pendingFocus = ['.g-collect-q .g-ans', '[data-role="custom-ind"]']
      removeIndicator(el.dataset.row, +el.dataset.old)
      attachIndicatorInstance(el.dataset.row, instanceFromRef(el.dataset.swapInd))
    }
  })
}

// Text typed in a "write your own" box but not yet added (no Enter, no Add) is kept
// as a statement when the person moves on, rather than lost.
function keepTyped(root, step, levels) {
  const own = root.querySelector('[data-role="custom"]')
  if (own && own.value.trim() && levels[step - 1]) addCustomRow(root, step, levels)
  const ind = root.querySelector('[data-role="custom-ind"]')
  if (ind && ind.value.trim()) addCustomIndicator(root)
}

function addCustomRow(root, step, levels, saveToBank) {
  const input = root.querySelector('[data-role="custom"]')
  if (!input || !input.value.trim()) return
  const lvl = levels[step - 1]
  const text = input.value.trim()
  if (saveToBank) {
    saveToUserBank({
      levelId: lvl.dataLevelIds[0],
      text,
      sector: state.model.sector || '',
    })
  }
  addRow(lvl.id, { text, from: singleParentFor(lvl.id) })
}

function addCustomIndicator(root) {
  const input = root.querySelector('[data-role="custom-ind"]')
  const btn = root.querySelector('[data-act="add-custom-ind"]')
  if (!input || !input.value.trim() || !btn) return
  const inst = blankIndicatorInstance()
  inst.statement = input.value.trim()
  attachIndicatorInstance(btn.dataset.row, inst)
}
