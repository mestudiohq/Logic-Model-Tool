import { levelsOf } from '../data.js'
import { state, rowOrder } from '../store.js'
import { escapeXml as escapeHtml } from '../export/ooxml.js'

// SVG diagram of the model: deterministic lanes, no free placement.
// Optional on-screen card controls preserve the same export geometry.
// Visual grammar and connector routing ported from the internal Logic Model
// Canvas (merge-by-target bus routing), re-implemented as analytic geometry so
// nothing depends on DOM measurement. The same builder feeds the on-screen
// Diagram view, the SVG/PNG downloads, the print document, and the Word embed,
// so every surface shows the identical diagram.
//
// Port fixes over the original canvas implementation:
// - rails rank only the targets that need one (indegree > 1), clamped to the
//   inter-lane channel, instead of using the raw lane seq (which could escape);
// - the shared entry segment into a multi-parent target is drawn once, so one
//   arrowhead per entry instead of N stacked copies.

const GAP = 22 // vertical gap between cards
const CROSS_PAD = 42 // lane inset each side; also the connector channel width
const TOP_GUTTER = 44 // room for the lane label pill
const LINE_H = 18
const FONT_SIZE = 13.5
const PAD_X_LEFT = 22 // card text inset (accent bar + padding)
const PAD_X_RIGHT = 13
const PAD_X_RIGHT_EDIT = 32 // room for the edit pencil (30 px box at the top right corner)
const PAD_Y = 11
const CARD_MIN_H = 52
const MIN_LANE_W = 200
const RAIL_INSET = 16
const RAIL_STEP = 9
const ENTRY_INSET = 12
const FONT_STACK = `'Segoe UI', system-ui, -apple-system, Roboto, Helvetica, Arial, sans-serif`

const PALETTE = ['#8A5DC0', '#477FCC', '#489C94', '#7D972C', '#C86E29']
const APEX_FILL = '#FBF4E7'
const APEX_ACCENT = '#B07314'
// Connecting lines in a light teal rather than slate gray.
const SLATE = '#3F8795'
const EDGE_PICKED = '#B66C00'
const INK = '#16222F'
const STAR = '#B07314'
// Card codes come from the level names the grantee sees (Activity A1, Short-term
// outcome ST1, a renamed "Impact" I1), so a code never names a level in words the
// model no longer uses. Two levels that would share a code are told apart by the
// first letter where their names differ (Output O, Outcome OC).

const LEVEL_CODES = { L1: 'A', L2: 'O', L3: 'ST', L4: 'LT', L5: 'C' }

function laneColor(i, n) {
  if (n >= PALETTE.length) return PALETTE[Math.min(i, PALETTE.length - 1)]
  if (n === 4) return PALETTE[[0, 1, 3, 4][i]]
  if (n === 3) return PALETTE[[0, 2, 4][i]]
  return PALETTE[Math.round((i * (PALETTE.length - 1)) / Math.max(1, n - 1))]
}
function initials(label) {
  return (
    String(label || '')
      .split(/[\s-]+/)
      .filter(Boolean)
      .map((w) => Array.from(w)[0])
      .join('')
      .toUpperCase()
      .slice(0, 2) || '?'
  )
}
function lanePrefixes(labels) {
  const owner = new Map()
  return labels.map((label, i) => {
    let p = initials(label)
    if (owner.has(p)) {
      const me = String(label).toUpperCase()
      const other = String(labels[owner.get(p)]).toUpperCase()
      let k = 1
      while (k < me.length && me[k] === other[k]) k++
      p = me[0] + (me.slice(k).replace(/[^A-Z]/g, '')[0] || String(i + 1))
      if (owner.has(p)) p += String(i + 1)
    }
    owner.set(p, i)
    return p
  })
}

// Word-wrap via canvas measureText: real measurement, no DOM, works under
// file:// and inside export flows.
let _ctx = null
function ctx() {
  if (!_ctx) _ctx = document.createElement('canvas').getContext('2d')
  return _ctx
}
function wrapText(text, maxWidth, fontSize = FONT_SIZE) {
  const c = ctx()
  c.font = `${fontSize}px ${FONT_STACK}`
  // A hyphenated word wider than the card ("account-opening") may break after
  // its hyphen, so it never runs past the card's edge.
  const tokens = []
  for (const word of String(text).split(/\s+/).filter(Boolean)) {
    let part=''
    for(const ch of Array.from(word)) {
      if(part && c.measureText(part+ch).width>maxWidth) {tokens.push({t:part,glue:false});part=ch}
      else part+=ch
    }
    if(part)tokens.push({t:part,glue:false})
  }
  const lines = []
  let line = ''
  for (const { t: w, glue } of tokens) {
    const probe = line ? line + (glue ? '' : ' ') + w : w
    if (c.measureText(probe).width <= maxWidth || !line) line = probe
    else {
      lines.push(line)
      line = w
    }
  }
  if (line) lines.push(line)
  return lines.length ? lines : ['']
}
// The first `max` lines, the last one ending in an ellipsis that fits the card.
function clipLines(lines, max, maxWidth, fontSize) {
  const c = ctx()
  c.font = `${fontSize}px ${FONT_STACK}`
  let last = lines[max - 1]
  while (last && c.measureText(last + '\u2026').width > maxWidth) last = last.slice(0, -1)
  return [...lines.slice(0, max - 1), last.trimEnd() + '\u2026']
}
// A word wider than the card text area (for example "Neighborhood" in a narrow
// lane) is never split mid-word: the card text shrinks, down to MIN_FONT_SIZE,
// until the longest word fits. Only below that floor does a word break.
const MIN_FONT_SIZE = 9.5
function fitFontSize(text, maxWidth) {
  const c = ctx()
  c.font = `${FONT_SIZE}px ${FONT_STACK}`
  let widest = 0
  for (const word of String(text).split(/\s+/).filter(Boolean)) widest = Math.max(widest, c.measureText(word).width)
  if (!widest || widest <= maxWidth) return FONT_SIZE
  return Math.max(MIN_FONT_SIZE, Math.floor((FONT_SIZE * maxWidth / widest) * 10) / 10)
}
function textWidth(text, px, weight) {
  const c = ctx()
  c.font = `${weight || 400} ${px}px ${FONT_STACK}`
  return c.measureText(text).width
}

// --- geometry ---------------------------------------------------------------
// Lays out cards and returns everything the renderer and the edge router need.
function layout(model, totalWidth, opts = {}) {
  const levels = levelsOf(model.presetId)
  const n = levels.length
  const laneW = Math.max(opts.minLaneW||MIN_LANE_W, Math.floor(totalWidth / n))
  const width = laneW * n
  const cardW = laneW - (opts.crossPad ?? CROSS_PAD) * 2
  const innerW = cardW - PAD_X_LEFT - (opts.editAction ? PAD_X_RIGHT_EDIT : PAD_X_RIGHT)

  const names = levels.map((lvl) => (model.labelOverrides || {})[lvl.id] || (opts.plainLabels ? lvl.label.replace(/\s*\*$/, '') : lvl.label))
  // Default level names keep their short codes, keyed by level id; a renamed level gets a code from its own name.
  const prefixes = lanePrefixes(names).map((code,i)=>(!(model.labelOverrides || {})[levels[i].id] && LEVEL_CODES[levels[i].id])||code)
  const labelLines = names.map(name=>wrapText(name,laneW-28,12))
  // Each start card of a level-skipping link needs its own top rail; three fit
  // in the usual gutter.
  const laneOfRow = new Map(model.rows.map(r => [r.id, levels.findIndex(l => l.id === r.levelId)]))
  const skipSources = new Set(model.rows.flatMap(r => (r.from || []).filter(id => laneOfRow.has(id) && laneOfRow.get(r.id) !== laneOfRow.get(id) + 1)))
  const topGutter = Math.max(TOP_GUTTER, ...labelLines.map(lines=>lines.length*15+30)) + Math.max(0, skipSources.size - 3) * 4
  const lanes = levels.map((lvl, i) => ({
    level: lvl,
    idx: i,
    x: i * laneW,
    color: laneColor(i, n),
    apex: i === n - 1,
    label: names[i],
    labelLines: labelLines[i],
    prefix: prefixes[i],
    cards: [],
  }))

  const byId = new Map()
  let counter
  for (const lane of lanes) {
    let y = topGutter + GAP
    counter = 0
    for (const r of model.rows) {
      if (r.levelId !== lane.level.id || !r.text.trim() && !r.diagramPlaceholder) continue
      counter += 1
      const code = lane.prefix + counter
      const cardText = code + '. ' + r.text.trim()
      const fontSize = r.diagramPlaceholder ? FONT_SIZE : fitFontSize(cardText, innerW)
      let lines = r.diagramPlaceholder ? [] : wrapText(cardText, innerW, fontSize)
      // On the fitted canvas one very long statement would shrink every card, so
      // its card stops early; pictures and documents keep the full text.
      const clipped = !!opts.maxCardLines && lines.length > opts.maxCardLines
      if (clipped) lines = clipLines(lines, opts.maxCardLines, innerW, fontSize)
      const h = Math.max(CARD_MIN_H, lines.length * LINE_H + PAD_Y * 2) + ((opts.indicatorRefs?.[r.id]?.length) ? 24 : 0)
      const card = {
        row: r,
        code,
        lines,
        fontSize,
        clipped,
        x: lane.x + (opts.crossPad ?? CROSS_PAD),
        y,
        w: cardW,
        h,
        lane,
      }
      lane.cards.push(card)
      byId.set(r.id, card)
      y += h + GAP
    }
    lane.bottom = y + (opts.laneAdd ? 44 : 0)
  }
  return { levels, lanes, byId, width, laneW, topGutter }
}

// --- edges --------------------------------------------------------------------
// Draw only authored connections. No relationship is inferred from lane order.
function collectEdges(model, geo) {
  const edges = []
  const orderOf = (levelId) => {
    const lvl = geo.levels.find((l) => l.id === levelId)
    return lvl ? lvl.order : 0
  }
  for (const r of model.rows) {
    const target = geo.byId.get(r.id)
    if (!target) continue
    for (const pid of r.from || []) {
      const source = geo.byId.get(pid)
      if (!source) continue
      if (rowOrder(source.row,model) >= rowOrder(target.row,model)) continue
      edges.push({ s: source, t: target })
    }
  }
  return { edges, derived: false }
}

// Splits an H/V path into axis-aligned stretches: {v, at, lo, hi}.
function stretches(pts) {
  const out=[]
  for(let i=1;i<pts.length;i++){const [x1,y1]=pts[i-1],[x2,y2]=pts[i];if(x1===x2&&y1!==y2)out.push({v:true,at:x1,lo:Math.min(y1,y2),hi:Math.max(y1,y2)});else if(y1===y2&&x1!==x2)out.push({v:false,at:y1,lo:Math.min(x1,x2),hi:Math.max(x1,x2)})}
  return out
}
// The parts of one stretch that no other line covers.
function ownParts(st, others) {
  let parts=[[st.lo,st.hi]]
  others.filter(o=>o.v===st.v&&Math.abs(o.at-st.at)<1).forEach(o=>{parts=parts.flatMap(([lo,hi])=>o.hi<=lo||o.lo>=hi?[[lo,hi]]:[[lo,Math.max(lo,o.lo)],[Math.min(hi,o.hi),hi]]).filter(([lo,hi])=>hi-lo>6)})
  return parts.map(([lo,hi])=>st.v?`M ${st.at},${lo} V ${hi}`:`M ${lo},${st.at} H ${hi}`)
}

// --- routing ------------------------------------------------------------------
// Every set of connections must read as itself, and every connection needs a
// stretch of its own to click. A fan (one start card, or one end card) keeps a
// shared trunk. Where several start cards and several end cards would share one
// trunk, each start card gets its own vertical rail and each connection enters
// its end card at its own height.
const SNAP = 4 // lines closer than this read as one line
const TOP_STEP = 4 // spacing of the top rails used by level-skipping links
const midY = (card) => card.y + card.h / 2
const isAdjacent = (e) => e.t.lane.idx === e.s.lane.idx + 1

function groupBy(list, key) {
  const out = new Map()
  for (const item of list) {
    const k = key(item)
    if (!out.has(k)) out.set(k, [])
    out.get(k).push(item)
  }
  return out
}
// Level-skipping links into one section from several start cards to several
// end cards: they may not share a drop into an end card.
function skipMesh(edges) {
  const lists = [...groupBy(edges.filter((e) => !isAdjacent(e)), (e) => e.t.lane.idx).values()]
  return lists.filter((l) => new Set(l.map((e) => e.s)).size > 1 && new Set(l.map((e) => e.t)).size > 1).flat()
}
// Next-level edges whose vertical spans touch would share one trunk.
function trunks(edges) {
  const out = []
  for (const list of groupBy(edges.filter(isAdjacent), (e) => e.s.lane.idx).values()) {
    const span = (e) => [Math.min(midY(e.s), midY(e.t)), Math.max(midY(e.s), midY(e.t))]
    let current = null
    for (const e of list.slice().sort((a, b) => span(a)[0] - span(b)[0])) {
      const [lo, hi] = span(e)
      if (current && lo <= current.hi + SNAP * 2) {
        current.edges.push(e)
        current.hi = Math.max(current.hi, hi)
      } else out.push((current = { edges: [e], hi }))
    }
  }
  for (const t of out) t.mesh = new Set(t.edges.map((e) => e.s)).size > 1 && new Set(t.edges.map((e) => e.t)).size > 1
  return out
}
// The height at which each edge enters its end card. It never lines up with the
// stub leaving another card, which would read as a connection that is not there.
function entryHeights(edges, mesh) {
  const port = new Map()
  for (const [t, incoming] of groupBy(edges, (e) => e.t)) {
    const split = incoming.some((e) => mesh.has(e))
    const apart = (e) => split && (isAdjacent(e) || mesh.has(e))
    // Links dropping from the top rail enter above the others.
    const own = incoming.filter(apart).sort((a, b) => isAdjacent(a) - isAdjacent(b) || midY(a.s) - midY(b.s)).map((e) => [e])
    const rest = incoming.filter((e) => !apart(e))
    const ports = rest.length ? [...own, rest] : own
    const center = midY(t), reach = t.h / 2 - 6
    const step = ports.length > 1 ? Math.min(14, (t.h - 12) / (ports.length - 1)) : 0
    const exits = edges.filter((e) => e.s.lane.idx === t.lane.idx - 1)
    const taken = []
    ports.forEach((list, i) => {
      const base = center + (i - (ports.length - 1) / 2) * step
      const tries = (step ? [0, -3, 3, -5, 5, -7, 7] : [0, -7, 7, -14, 14, -20, 20]).map((d) => base + d)
      const free = (y) =>
        Math.abs(y - center) <= reach &&
        !taken.some((other) => Math.abs(other - y) < Math.min(SNAP, step || SNAP)) &&
        !exits.some((x) => Math.abs(midY(x.s) - y) < SNAP && !list.some((e) => e.s === x.s))
      const y = tries.find(free) ?? base
      taken.push(y)
      for (const e of list) port.set(e, y)
    })
  }
  return port
}
function routeEdges(edges, topGutter) {
  const all = trunks(edges)
  const mesh = new Set([...all.filter((t) => t.mesh).flatMap((t) => t.edges), ...skipMesh(edges)])
  const port = entryHeights(edges, mesh)
  // Vertical stretches. Two that belong to different cards never share an x
  // where their heights overlap.
  const taken = []
  const xOf = new Map() // edge -> { bus } or { out, entry }
  const place = (list, field, ys, tries) => {
    const lo = Math.min(...ys), hi = Math.max(...ys)
    const clashes = (x) => taken.filter((v) => Math.abs(v.x - x) < 3 && v.lo <= hi + SNAP && lo <= v.hi + SNAP).length
    const x = tries.find((v) => !clashes(v)) ?? tries.slice().sort((a, b) => clashes(a) - clashes(b))[0]
    if (hi - lo > 0.5) taken.push({ x, lo, hi })
    for (const e of list) xOf.set(e, { ...xOf.get(e), [field]: x })
  }
  const around = (x, offsets) => offsets.map((d) => x + d)
  for (const trunk of all.filter((t) => !t.mesh)) {
    const { s, t } = trunk.edges[0]
    place(trunk.edges, 'bus', trunk.edges.flatMap((e) => [midY(e.s), port.get(e)]), around((s.x + s.w + t.x) / 2, [0, -6, 6, -12, 12]))
  }
  for (const trunk of all.filter((t) => t.mesh)) {
    const sources = [...groupBy(trunk.edges, (e) => e.s)].sort((a, b) => midY(a[0]) - midY(b[0]))
    const from = sources[0][0].x + sources[0][0].w + 6, to = trunk.edges[0].t.x - 12
    const slots = sources.map((_, i) => from + (i * (to - from)) / (sources.length - 1))
    sources.forEach(([source, list], i) =>
      place(list, 'bus', [midY(source), ...list.map((e) => port.get(e))], [...slots.slice(i), ...slots.slice(0, i)]))
  }
  // Level-skipping (and same-level) links travel along a top rail outside every
  // statement box: one rail per start card.
  const skips = edges.filter((e) => !isAdjacent(e))
  const topOf = new Map()
  const bySource = groupBy(skips, (e) => e.s)
  ;[...bySource.keys()].forEach((source, i) => topOf.set(source, topGutter - 3 - i * TOP_STEP))
  // Vertical positions beside a card, spread over the channel between sections.
  const beside = (edge, dir, card, count) => {
    const channel = 2 * (card.x - card.lane.x)
    const step = Math.min(7, (channel - 14) / Math.max(1, count - 1))
    const even = Array.from({ length: Math.max(5, count) }, (_, i) => edge + dir * (8 + i * step))
    // Narrow positions in between, used only when every even one is taken.
    const fine = Array.from({ length: Math.floor((channel - 12) / 3.5) + 1 }, (_, i) => edge + dir * (6 + i * 3.5))
    return [...even, ...fine]
  }
  for (const [source, list] of bySource)
    place(list, 'out', [topOf.get(source), midY(source)], beside(source.x + source.w, 1, source, bySource.size))
  const drops = [...groupBy(skips, (e) => (mesh.has(e) ? e : e.t)).values()]
  for (const list of drops)
    place(list, 'entry', [...list.map((e) => topOf.get(e.s)), ...list.map((e) => port.get(e))], beside(list[0].t.x, -1, list[0].t, drops.length))
  return edges.map((e) => {
    const sx = e.s.x + e.s.w, sy = midY(e.s), tx = e.t.x, ty = port.get(e), x = xOf.get(e)
    if (isAdjacent(e)) return [[sx, sy], [x.bus, sy], [x.bus, ty], [tx, ty]]
    const top = topOf.get(e.s)
    return [[sx, sy], [x.out, sy], [x.out, top], [x.entry, top], [x.entry, ty], [tx, ty]]
  })
}
function edgeSvg(edges, topGutter, opts = {}) {
  const lines=[], picks=[], hits=[], solo=[]
  const routes=routeEdges(edges, topGutter)
  const all=routes.map(stretches)
  edges.forEach((edge,index) => {
    const {s,t}=edge, pts=routes[index]
    const d='M '+pts[0].join(',')+' '+pts.slice(1).map(([x,y],i)=>x===pts[i][0]?`V ${y}`:`H ${x}`).join(' ')
    const key=`${s.row.id}:${t.row.id}`, picked=opts.selectedEdge===key
    // The selected line is drawn last so its color shows on shared stretches.
    ;(picked?picks:lines).push(`<path data-edge="${escapeHtml(key)}" d="${d}" fill="none" stroke="${picked?EDGE_PICKED:SLATE}" stroke-width="${picked?3.5:1.8}" marker-end="url(#${picked?'lmArrowPicked':'lmArrow'})"/>`)
    // Build adds a wide, invisible hit line so a thin connection is easy to click.
    if(!opts.edgeAction||s.row.diagramPlaceholder||t.row.diagramPlaceholder)return
    const act=escapeHtml(opts.edgeAction+':'+key), hit='fill="none" stroke="#000000" stroke-opacity="0" stroke-width="12" pointer-events="stroke"'
    hits.push(`<path data-edge-hit="${escapeHtml(key)}" data-act="${act}" role="button" tabindex="0" aria-pressed="${picked}" aria-label="Connection ${escapeHtml(s.code)} to ${escapeHtml(t.code)}" d="${d}" ${hit}/>`)
    // Lines can share stretches (one start card, one end card); the stretches only
    // this line uses sit on top, so a click there always picks this line.
    const others=all.filter((_,i)=>i!==index).flat()
    const own=all[index].flatMap(st=>ownParts(st,others)).join(' ')
    if(own)solo.push(`<path data-edge-own="${escapeHtml(key)}" data-act="${act}" aria-hidden="true" d="${own}" ${hit}/>`)
  })
  return [...lines,...picks,...hits,...solo].join('\n')
}

// --- cards + frame ------------------------------------------------------------
function cardSvg(card, opts = {}) {
  const apex = card.lane.apex
  const accent = apex ? APEX_ACCENT : card.lane.color
  const fill = apex ? APEX_FILL : '#FFFFFF'
  const star = card.row.priority
  const fs = card.fontSize && card.fontSize !== FONT_SIZE ? ` font-size="${card.fontSize}"` : ''
  const tspans = card.lines
    .map((ln, i) => {
      const y = card.y + PAD_Y + LINE_H * (i + 0.75)
      if (i === 0) {
        const prefix = card.code + '.'
        const rest = escapeHtml(ln.slice(prefix.length))
        return `<text x="${card.x + PAD_X_LEFT}" y="${y}" fill="${INK}"${fs}><tspan fill="${star ? STAR : accent}" font-weight="600">${
          star ? '&#9733; ' : ''
        }${escapeHtml(prefix)}</tspan>${rest}</text>`
      }
      return `<text x="${card.x + PAD_X_LEFT}" y="${y}" fill="${INK}"${fs}>${escapeHtml(ln)}</text>`
    })
    .join('\n')
  const actionable = opts.cardAction && !card.row.diagramPlaceholder && !card.row.id.startsWith('draft-')
  const action = actionable ? `${opts.cardAction}:${card.row.id}` : card.row.diagramPlaceholder && opts.levelAction ? `${opts.levelAction}:${card.row.levelId}` : ''
  const selected = opts.selectedId === card.row.id
  // While a connection source is picked, cards in the next section are targets;
  // every other card is visibly not a target.
  const connectRole = opts.connectTargets && !selected && actionable ? (opts.connectTargets.has(card.row.id) ? 'target' : 'blocked') : ''
  const refs = opts.indicatorRefs?.[card.row.id] || []
  const controls = action ? ` data-act="${escapeHtml(action)}" role="button" tabindex="0" aria-label="${escapeHtml(card.code + '. ' + (card.row.text || card.lane.label))}"${opts.cardAction==='connect-box'?` aria-pressed="${selected}"`:''}${connectRole?` data-connect="${connectRole}"`:''}${connectRole==='blocked'?' aria-disabled="true" opacity="0.35"':''}` : ''
  return `<g data-row-id="${escapeHtml(card.row.id)}"${controls}>
  ${card.clipped ? `<title>${escapeHtml(card.code + '. ' + card.row.text.trim())}</title>` : ''}
  ${connectRole==='target' ? `<rect x="${card.x-5}" y="${card.y-5}" width="${card.w+10}" height="${card.h+10}" rx="12" fill="#EAF8F1" stroke="#14764A" stroke-width="2.5" stroke-dasharray="7 4"/>` : ''}
  ${selected ? `<rect x="${card.x-5}" y="${card.y-5}" width="${card.w+10}" height="${card.h+10}" rx="12" fill="#D8F4E7" stroke="#14764A" stroke-width="3"/>` : ''}
  <rect x="${card.x}" y="${card.y}" width="${card.w}" height="${card.h}" rx="9" fill="${fill}" stroke="${accent}" stroke-opacity="0.55" stroke-width="1.2"/>
  <rect x="${card.x + 5}" y="${card.y + 10}" width="5" height="${Math.max(8, card.h - 20)}" rx="2" fill="${accent}"/>
  ${tspans}
  ${opts.editAction && !card.row.diagramPlaceholder && !card.row.id.startsWith('draft-') ? `<g data-act="${escapeHtml(opts.editAction+':'+card.row.id)}" role="button" tabindex="0" aria-label="Edit ${escapeHtml(card.code)}"><title>Edit Statement</title><rect x="${card.x+card.w-27}" y="${card.y-7}" width="30" height="30" rx="5" fill="#fff"/><path d="M${card.x+card.w-19} ${card.y+10} l9 -9 4 4 -9 9 -5 1 z" fill="none" stroke="#2469B0" stroke-width="1.6"/></g>` : ''}
  ${refs.length ? `<text data-indicator-refs="${escapeHtml(card.row.id)}" x="${card.x+PAD_X_LEFT}" y="${card.y+card.h-10}" fill="#14764A" font-size="12" font-weight="600">Indicators: ${refs.join(', ')}</text>` : ''}
</g>`
}

function laneFrameSvg(lane, height, opts = {}) {
  // Build shows a check on a lane header once the lane has a statement.
  const done=opts.laneChecks&&lane.cards.some(c=>!c.row.diagramPlaceholder&&!c.row.id.startsWith('draft-'))
  const lines=done?[...lane.labelLines.slice(0,-1),lane.labelLines.at(-1)+' ✓']:lane.labelLines
  const pillWidth=Math.min(lane.laneW-12,Math.max(...lines.map(text=>textWidth(text,12,600)))+22)
  return `<rect x="${lane.x}" y="0" width="${lane.laneW}" height="${height}" fill="${lane.color}" opacity="0.05"/>
<g data-level-heading="${escapeHtml(lane.level.id)}"${opts.levelAction?` data-act="${escapeHtml(opts.levelAction+':'+lane.level.id)}" role="button" tabindex="0" aria-label="${escapeHtml(opts.levelActionLabel||'Choose Indicators')}: ${escapeHtml(lane.label)}"${opts.activeLevel!==undefined?` aria-pressed="${opts.activeLevel===lane.level.id}"`:''}`: ''}>${opts.levelAction?`<title>${escapeHtml(opts.levelActionLabel||'Choose Indicators')}</title>`:''}${opts.activeLevel===lane.level.id?`<rect x="${lane.x+(lane.laneW-pillWidth)/2-4}" y="4" width="${pillWidth+8}" height="${lines.length*15+18}" rx="8" fill="none" stroke="${INK}" stroke-width="2.5"/>`:''}<rect x="${lane.x+(lane.laneW-pillWidth)/2}" y="8" width="${pillWidth}" height="${lines.length*15+10}" rx="5" fill="${lane.color}"/>
${lines.map((text,i)=>`<text x="${lane.x+lane.laneW/2}" y="${24+i*15}" text-anchor="middle" fill="#FFFFFF" font-size="12" font-weight="600">${escapeHtml(text)}</text>`).join('')}</g>${opts.laneAdd?`<g data-act="${escapeHtml(opts.laneAdd+':'+lane.level.id)}" data-lane-add="${escapeHtml(lane.level.id)}" role="button" tabindex="0" aria-label="Add to ${escapeHtml(lane.label)}"><title>Add To ${escapeHtml(lane.label)}</title><circle cx="${lane.x+lane.laneW/2}" cy="${lane.bottom-26}" r="16" fill="#FFFFFF" stroke="${lane.color}" stroke-width="2"/><path d="M${lane.x+lane.laneW/2-7} ${lane.bottom-26} h14 M${lane.x+lane.laneW/2} ${lane.bottom-33} v14" stroke="${lane.color}" stroke-width="2.5" stroke-linecap="round"/></g>`:''}`
}

// --- public API ---------------------------------------------------------------
// Returns { svg, width, height, derived } for the given model. Fully
// self-contained SVG: system font stack, no external references, safe to
// rasterize under file://.
export function buildDiagramSvg(model, opts = {}) {
  // Preview-only placeholders use the exact export renderer without adding
  // invented statements or connections to the person's working model.
  if (opts.blank) {
    const levels = levelsOf(model.presetId)
    model = { ...model, rows: levels.flatMap((level, index) =>
      Array.from({length:index===levels.length-1?1:2}, (_, item) => ({
        id:`blank-${index}-${item}`, levelId:level.id, text:'',
        diagramPlaceholder:true,
        from:index ? (index===levels.length-1 ? [0,1] : [item]).map(n=>`blank-${index-1}-${n}`) : [],
      }))) }
  }
  const geo = layout(model, opts.width || 1240, opts)
  geo.lanes.forEach((l) => (l.laneW = geo.laneW))
  // On screen the lane tints fill the visible container; exports stay tight.
  // On screen the diagram keeps a 320 px floor; an exported picture (opts.fitContent) ends at its last card.
  geo.height = Math.max(opts.fitContent ? 120 : 320, opts.minHeight || 0,...geo.lanes.map((l) => l.bottom))
  const { edges, derived } = collectEdges(model, geo)
  const frame = geo.lanes.map((l) => laneFrameSvg(l, geo.height, opts)).join('\n')
  const paths = edgeSvg(edges, geo.topGutter, opts)
  const cards = geo.lanes.flatMap((l) => l.cards).map(card=>cardSvg(card, opts)).join('\n')
  const svg = `<svg role="${opts.cardAction?'group':'img'}" aria-label="Logic model diagram with ${edges.length} connections" xmlns="http://www.w3.org/2000/svg" width="${geo.width}" height="${geo.height}" viewBox="0 0 ${geo.width} ${geo.height}" font-family="${FONT_STACK.replace(/"/g, '&quot;')}" font-size="${FONT_SIZE}">
<defs>
  <marker id="lmArrow" markerWidth="13" markerHeight="13" viewBox="-10 -10 20 20" markerUnits="strokeWidth" orient="auto-start-reverse" refX="0" refY="0">
    <polyline points="-5,-4 0,0 -5,4 -5,-4" fill="${SLATE}" stroke="${SLATE}" stroke-width="1" stroke-linecap="round" stroke-linejoin="round"/>
  </marker>
  <marker id="lmArrowPicked" markerWidth="13" markerHeight="13" viewBox="-10 -10 20 20" markerUnits="strokeWidth" orient="auto-start-reverse" refX="0" refY="0">
    <polyline points="-5,-4 0,0 -5,4 -5,-4" fill="${EDGE_PICKED}" stroke="${EDGE_PICKED}" stroke-width="1" stroke-linecap="round" stroke-linejoin="round"/>
  </marker>
</defs>
<rect x="0" y="0" width="${geo.width}" height="${geo.height}" fill="#FFFFFF"/>
${frame}
${paths}
${cards}
</svg>`
  return { svg, width: geo.width, height: geo.height, derived, edgeCount: edges.length, hasCards: geo.lanes.some((l) => l.cards.length), rowCodes: Object.fromEntries(geo.lanes.flatMap(l => l.cards.map(c => [c.row.id, c.code]))) }
}

// The on-screen Diagram view (read-only).
export function renderDiagram(container) {
  const m = state.model
  const avail = Math.max(container.clientWidth - 48, 0)
  const built = buildDiagramSvg(m, { width: avail, minHeight: container.clientHeight - 60 })
  container.innerHTML = `
    <div class="diagram-wrap">
      ${
        built.hasCards
          ? (built.derived
              ? `<p class="diagram-note">Lines are inferred from level order. To draw the real chain, use "Follows from" on each statement in the workbench.</p>`
              : '') +
            `<div class="diagram-tools">
               <button class="btn-secondary btn-sm" data-act="export-png" title="Download the diagram as a picture (PNG) for documents and slides">Download as image</button>
               <button class="btn-secondary btn-sm" data-act="export-svg" title="Download the diagram as an SVG image, which stays sharp at any size for printing">Download as SVG</button>
             </div>
             <div class="diagram-scroll">${built.svg}</div>`
          : `<div class="empty-state"><h2>Nothing to draw yet</h2><p>Add statements in the workbench and the diagram builds itself here.</p></div>`
      }
    </div>`
}
