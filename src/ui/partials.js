import { COPY, LIBRARY, libraryCounts } from '../data.js'
import { describeSource } from '../library-source.js'
import { escapeHtml, attr } from '../util.js'
import { saveStatusText, storageFailed } from '../store.js'

// Shared render partials used by the workbench editor, the guided stepper, and
// the library panel, so the same concept never renders two different ways.

// Flash the header's save indicator. Safe anywhere: no-op when absent.
export function flashSave() {
  const b = document.querySelector('[data-role="save"]')
  if (!b) return
  b.textContent = saveStatusText()
  b.classList.toggle('fail', storageFailed())
  if (storageFailed()) return
  b.classList.add('flash')
  clearTimeout(flashSave._t)
  flashSave._t = setTimeout(() => b.classList.remove('flash'), 700)
}

// A box holding more than an Excel cell can: say so once, when it happens (a long
// paste), so the shortened Excel file is no surprise. Nothing is cut in the tool.
const warnedLong = new WeakSet()
export function warnIfTooLong(t) {
  if (!t || typeof t.value !== 'string' || t.value.length <= 30000 || warnedLong.has(t)) return
  warnedLong.add(t)
  window.alert(
    'That is a lot of text for one box (over 30,000 characters). It stays in your saved file and in Word, but an Excel cell holds at most 32,000 characters, so the Excel file will shorten it.'
  )
}

// Data source and collection method, the two tags every library indicator
// carries, as one quiet caption ("Program records · Count from records"). The
// one pill on an indicator card is kept for the flag that needs action.
export function sourceChips(dataSource, collectionMethod) {
  const parts = [dataSource, collectionMethod].filter(Boolean)
  if (!parts.length) return ''
  return `<span class="src-caption">${parts
    .map((t) => `<span class="burden-chip b-src">${escapeHtml(t)}</span>`)
    .join('<span class="src-sep" aria-hidden="true">&middot;</span>')}</span>`
}

// Common names for a level (the preset's default plus its altLabels), so a
// grantee can pick the words their funder uses rather than invent them. With
// `current`, the select shows the name in use (and "your own" for a typed one);
// without it, it is a pick list whose placeholder resets after each choice.
// With `withOwn`, a last option lets the person type a name of their own.
export function levelNameSelect(lvl, current, withOwn) {
  const names = [lvl.label, ...(lvl.altLabels || [])]
  const L = COPY.levelNames
  const opts = names
    .map(
      (n, i) =>
        `<option value="${attr(n)}" ${current === n ? 'selected' : ''}>${escapeHtml(n)}${
          i === 0 && !withOwn ? ' ' + escapeHtml(L.defaultSuffix) : ''
        }</option>`
    )
    .join('')
  const own =
    current && !names.includes(current)
      ? `<option value="" selected disabled>${escapeHtml(current)}</option>`
      : ''
  const placeholder = current == null ? `<option value="" selected disabled>${escapeHtml(L.pickLabel)}</option>` : ''
  const typeOwn = withOwn ? `<option value="__own__">${escapeHtml(L.ownOption)}</option>` : ''
  return `<select class="level-name-pick" data-role="level-name-pick" data-level="${attr(lvl.id)}" title="${attr(
    L.pickTitle
  )}" aria-label="${attr(L.pickTitle)}">${placeholder}${own}${opts}${typeOwn}</select>`
}

export function flagChip() {
  return `<span class="flag-chip">${escapeHtml(COPY.measurability.flagChip)}</span>`
}

// The collects-today question. Buttons carry both data-act="answer" (workbench
// delegate) and bare data-answer (guided delegate), so one partial serves both.
export function collectsQuestion(rowId, idx) {
  const btn = (key) =>
    `<button class="g-ans" data-act="answer" data-answer="${key}" data-row="${attr(rowId)}" data-ind="${idx}">${escapeHtml(
      COPY.measurability.answers[key]
    )}</button>`
  return `<div class="g-collect-q">
    <span>${escapeHtml(COPY.measurability.question)}</span>
    <span class="g-collect-btns">${btn('yes')}${btn('not_yet')}${btn('not_sure')}</span>
  </div>`
}

// Which library is in use, any problem with it, and the ways to change it. Shown on
// the home screen and at the top of the library drawer.
export function libraryNote(compact) {
  const c = libraryCounts()
  const src = describeSource()
  return `<div class="lib-source${compact ? ' compact' : ''}">
    ${LIBRARY.warning ? `<div class="lib-warn" role="alert">${escapeHtml(LIBRARY.warning)}</div>` : ''}
    <div class="lib-source-line"><strong>Library in use:</strong> the ${escapeHtml(src)}: ${c.statements} statements, ${c.indicators} indicators, ${c.models} example programs.</div>
    <div class="lib-source-btns">
      <button class="btn-secondary btn-sm" data-act="choose-library" title="Use a library file (.json or .js) instead of the one built into this page">Choose a library file…</button>
      ${LIBRARY.source !== 'built-in' ? '<button class="btn-secondary btn-sm" data-act="library-builtin">Use the built-in library</button>' : ''}
      ${LIBRARY.folderAvailable && LIBRARY.source !== 'folder' ? '<button class="btn-secondary btn-sm" data-act="library-folder">Use the file next to this page</button>' : ''}
    </div>
  </div>`
}
