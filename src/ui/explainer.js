import { ICON } from './icons.js'
import { COPY, EXAMPLE_MODELS, exampleModelForSector } from '../data.js'
import { state, activeLevels, levelLabel, startGuided } from '../store.js'
import { escapeHtml } from '../util.js'

// "How it works": a plain-language introduction to logic models, reachable from
// the front door and from the header on every screen. It lives outside #app so a
// shell re-render never closes it, and it reads the active ladder, so the level
// names it teaches are the ones the grantee sees.

let host = null
let escHandler = null

export function openExplainer() {
  closeExplainer()
  host = document.createElement('div')
  host.className = 'wb-overlay explainer-overlay'
  host.setAttribute('role', 'dialog')
  host.setAttribute('aria-modal', 'true')
  host.setAttribute('aria-labelledby', 'explainer-title')
  host.innerHTML = renderExplainer()
  document.body.appendChild(host)
  host.addEventListener('click', (e) => {
    if (e.target === host) return closeExplainer()
    const act = e.target.closest('[data-act]')?.dataset.act
    if (act === 'explain-close') closeExplainer()
    else if (act === 'explain-start') {
      closeExplainer()
      startGuided()
    }
  })
  escHandler = (e) => {
    if (e.key === 'Escape') closeExplainer()
  }
  document.addEventListener('keydown', escHandler)
  host.querySelector('[data-act="explain-close"]').focus({ preventScroll: true })
  host.scrollTop = 0
}

export function closeExplainer() {
  if (escHandler) document.removeEventListener('keydown', escHandler)
  escHandler = null
  if (host) host.remove()
  host = null
}

// One linked chain from an example model: start at its top row and follow the
// authored "follows from" links down, then read it bottom to top joined by
// "so that", the way the copy says to read a ladder. On a shorter ladder a level
// that takes two dataset levels shows the first of them.
function exampleChain(levels) {
  const example =
    exampleModelForSector(state.model && state.model.sector) || EXAMPLE_MODELS[0]
  if (!example) return ''
  const byId = new Map(example.rows.map((r) => [r.id, r]))
  const top = example.rows
    .filter((r) => r.text)
    .sort((a, b) => b.levelId.localeCompare(a.levelId))[0]
  const chain = []
  for (let r = top; r && chain.length < 10; r = byId.get((r.from || [])[0])) chain.unshift(r)
  const steps = []
  for (const lvl of levels) {
    const row = chain.find((r) => lvl.dataLevelIds.includes(r.levelId))
    if (row) steps.push({ lvl, text: row.text })
  }
  if (steps.length < 2) return ''
  return `
    <h3>${escapeHtml(COPY.explainer.exampleTitle)}</h3>
    <p class="ex-source">${escapeHtml(example.title)}</p>
    <div class="ex-chain">
      ${steps
        .slice()
        .reverse()
        .map(
          (s) => `<div class="ex-step">
            <span class="ex-level">${escapeHtml(levelLabel(s.lvl))}</span>
            <span class="ex-text">${escapeHtml(s.text)}</span>
          </div>`
        )
        .join(`<div class="ex-sothat">${ICON.up} ${escapeHtml(COPY.export.closingSoThat)}</div>`)}
    </div>`
}

function renderExplainer() {
  const x = COPY.explainer
  const levels = activeLevels()
  return `
  <div class="view explainer">
    <header class="app-header explainer-head">
      <h1 id="explainer-title">${escapeHtml(x.title)}</h1>
      <button class="icon-btn" data-act="explain-close" aria-label="${escapeHtml(x.close)}" title="${escapeHtml(x.close)}">${ICON.x}</button>
    </header>
    <main class="app-main">
      <h3>${escapeHtml(x.whatTitle)}</h3>
      <p>${escapeHtml(x.what)}</p>

      <h3>${escapeHtml(x.ladderTitle)}</h3>
      <p>${escapeHtml(x.ladder)}</p>
      <ol class="ex-ladder" reversed>
        ${levels
          .slice()
          .reverse()
          .map(
            (l) =>
              `<li><strong>${escapeHtml(levelLabel(l))}</strong> ${escapeHtml(l.definition)}</li>`
          )
          .join('')}
      </ol>

      ${exampleChain(levels)}

      <h3>${escapeHtml(x.indicatorsTitle)}</h3>
      <p>${escapeHtml(x.indicators)}</p>

      <h3>${escapeHtml(x.focusTitle)}</h3>
      <p>${escapeHtml(x.focus)}</p>

      <h3>${escapeHtml(x.waysTitle)}</h3>
      <ul class="ex-ways">${x.ways.map((w) => `<li>${escapeHtml(w)}</li>`).join('')}</ul>

      <h3>${escapeHtml(x.wordsTitle)}</h3>
      <p>${escapeHtml(x.words)}</p>

      <h3>${escapeHtml(x.termsTitle)}</h3>
      <dl class="ex-terms">${x.terms
        .map(([t, d]) => `<dt>${escapeHtml(t)}</dt><dd>${escapeHtml(d)}</dd>`)
        .join('')}</dl>

      <h3>${escapeHtml(x.savingTitle)}</h3>
      <p>${escapeHtml(x.saving)}</p>
    </main>
    <footer class="app-footer">
      <button class="btn-secondary" data-act="explain-close">${escapeHtml(x.close)}</button>
      ${
        state.model
          ? ''
          : `<button class="btn-primary" data-act="explain-start">${escapeHtml(x.start)}</button>`
      }
    </footer>
  </div>`
}
