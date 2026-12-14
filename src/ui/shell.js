import {GLOSSARY} from './glossary.js'
import * as S from '../store.js'
import { ICON } from './icons.js'
import { COPY, EXAMPLE_MODELS, INDICATORS, PRESETS, LIBRARY, BUILT_IN_DATE, getSectors, getStatementLibrary, indicatorsForRow, alternativesFor, currentLibrary, statementProgramArea, suggestionOrderIds } from '../data.js'
import { getUserBank, saveToUserBank, removeFromUserBank } from '../userbank.js'
import { chooseLibraryFile, useBuiltInLibrary, useFolderLibrary } from '../library-source.js'
import { exportDocx } from '../export/docx.js'
import { exportXlsx } from '../export/xlsx.js'
import { exportSvg, exportPng } from '../export/graphic.js'
import { exportDocument } from '../export.js'
import { downloadBytes } from '../export/ooxml.js'
import { buildDiagramSvg } from './diagram.js'
import { escapeHtml as e, attr, prettySlug } from '../util.js'

// One workspace on the existing store, library and export engine. Ephemeral
// panels stay here; useful navigation is saved in model.workspace.
let root, initialized = false
const ui = { glossary: false, file: false, nav: false, examples: false, modal: null, notice: '', error: false, helpExample: false, query: '', area: '', level: '', idea: 0, tracking: false, zoom: 1, expanded: new Set() }
let returnFocus = null
const m = () => S.state.model
const levels = () => S.activeLevels()
const ws = () => m()?.workspace || {}
const row = id => m()?.rows.find(r => r.id === id)
const lvl = id => levels().find(l => l.id === id) || levels()[0]
const menuCase = text => String(text).replace(/\b[a-z]/g,c=>c.toUpperCase())
const label = id => menuCase(S.levelLabel(lvl(id)))
const activeLevel = () => levels().some(l => l.id === ws().levelId) ? ws().levelId : levels()[0].id
const mode = () => 'one'
const view = () => ui.results ? 'results-library' : ui.glossary ? 'glossary' : !m() || ['landing','home'].includes(S.state.view) ? 'home' : 'build'
const rows = id => m().rows.filter(r => r.levelId === id)
const ACTIVITY_MEASURE_GUIDANCE = 'Track this activity through its linked Outputs.'
const b = (text,act,cls='',extra='') => `<button type="button" class="${cls}" data-act="${attr(act)}" ${extra}>${text}</button>`
const field = (title,key,value,textarea=false,extra='') => `<label><span>${e(title)}</span>${textarea ? `<textarea data-field="${attr(key)}" ${extra}>${e(value)}</textarea>` : `<input data-field="${attr(key)}" value="${attr(value)}" ${extra}>`}</label>`
const option = (id,text,value) => `<option value="${attr(id)}" ${id===value?'selected':''}>${e(text)}</option>`
function announce(text) { root?.querySelector('[data-live]')?.replaceChildren(document.createTextNode(text)) }
function checkpoint() { S.commitDrafts(); S.flushPendingWrite() }
function navigate(next,values={}) {
  // Review and Measure live on Build. Old 'measure' opens the Table pane.
  if(next==='measure'){next='build';values={buildPane:'table',...values}}
  if(next==='build2'||next==='review')next='build'
  checkpoint(); ui.file=false;ui.nav=false;ui.modal=null;ui.notice='';ui.helpExample=false;ui.glossary=false;ui.results=null;ui.b2Edit=null;ui.b2Data=null
  if(next!=='home') S.setWorkspace({view:next,...values},true)
  ui.connections=false;ui.addNotice='';ui.connectSource=null;ui.connectNotice='';S.setView(next==='home'?'landing':next)
  focusMain()
}
function focusMain(){ const h=root.querySelector('main h1,main h2');if(h){h.tabIndex=-1;h.focus({preventScroll:true})} }
function selectorFor(el) {
  if(!el || !root.contains(el)) return null
  for(const key of ['focus','act','field','draft','rowtext','priority','connection','setting','statement-search','browse-indicator-search','statement-level','statement-sector','browse-indicator-level','browse-indicator-sector','measure-search','measure-sector','measure-row','library-search','library-sector','library-kind']) {
    const value=el.getAttribute("data-"+key)
    if(value!==null) return `[data-${key}="${CSS.escape(value)}"]`
  }
  return null
}
function tell(text,error=false){ui.notice=text;ui.error=error;renderShell(root)}
function open(kind,props={}) { checkpoint();returnFocus=selectorFor(document.activeElement);ui.file=false;ui.notice='';ui.error=false;ui.modal={kind,...props};renderShell(root);focusDialog() }
function focusDialog(){const d=root.querySelector('[role=dialog]');if(d){const el=d.querySelector('[data-cancel],button,input,select');el?.focus({preventScroll:true});d.scrollTop=0}}
function openNewIndicator(id,props={}) {
  const instance=S.blankIndicatorInstance(),untouched=JSON.stringify(instance)
  const index=S.attachIndicatorInstance(id,instance)
  if(index<0)return
  open('indicator',{id,index,newIndicatorId:instance.id,untouched,...props})
}
function discardUntouchedIndicator(d) {
  if(d?.kind!=='indicator'||!d.newIndicatorId)return
  const target=row(d.id),index=target?.indicators.findIndex(i=>i.id===d.newIndicatorId)
  if(index>=0&&JSON.stringify(target.indicators[index])===d.untouched)S.removeIndicator(d.id,index)
}
function close(){discardUntouchedIndicator(ui.modal);if(ui.modal?.kind==='details'&&row(ui.modal.id)&&!(ui.modal.rowText??row(ui.modal.id)?.text??'').trim()){ui.notice='Enter a statement before saving, or delete this statement.';ui.error=true;renderShell(root);return}if(ui.modal?.kind==='details'){ui.notice='';ui.error=false}checkpoint();ui.modal=ui.modal?.returnDialog||null;renderShell(root);if(returnFocus)root.querySelector(returnFocus)?.focus({preventScroll:true});returnFocus=null}
function replaceGuard(fn,title,action='Replace current work') {
  checkpoint()
  if(S.modelHasContent()) open('guard',{fn,title,action})
  else {ui.modal=null;fn()}
}
function chooseNew(){ui.clearPersonal=false;replaceGuard(()=>{S.resetWorkspace(!!ui.clearPersonal);ui.clearPersonal=false;ui.modal=null;S.setWorkspace({view:'build',mode:'one',levelId:levels()[0].id},true);navigate('build')},'Start A New Model?','Start New')}
function areaOptions(value){return option('','Not sure yet',value)+getSectors().map(s=>option(s.id,prettySlug(s.id),value)).join('')+option('other','Other program area',value)}

// Size from the rendered line width, not a character-count approximation.
// Typing only measures its own field; width/viewport changes are batched.
let statementObserver, statementFrame = 0
const statementWidths = new WeakMap(), statementQueue = new Set()
function sizeStatement(el) {
  if (!el?.isConnected || !(el.hasAttribute('data-rowtext') || el.hasAttribute('data-draft'))) return
  const pageX=window.scrollX, pageY=window.scrollY, localY=el.scrollTop, beforeHeight=el.offsetHeight
  const style=getComputedStyle(el), border=parseFloat(style.borderTopWidth)+parseFloat(style.borderBottomWidth)
  const inBuild=el.closest('.b2-panel')&&fitMode(), compactEdit=inBuild&&el.closest('.b2-panel.is-editing')&&window.innerHeight<=820
  const cap=compactEdit?Math.max(64,Math.floor(window.innerHeight*.10)):inBuild?Math.max(96,Math.floor(window.innerHeight*.14)):Math.max(144,Math.floor(window.innerHeight*.5))
  el.style.height='auto'
  el.style.overflowY='hidden'
  const needed=el.scrollHeight+border
  el.style.height=Math.min(needed,cap)+'px'
  const clipped=el.scrollHeight>el.clientHeight+1
  el.style.overflowY=clipped?'auto':'hidden'
  el.scrollTop=localY
  const hint=el.closest('.statement-field')?.querySelector('[data-row-scroll-hint]')
  if(hint)hint.hidden=!clipped
  if(inBuild&&beforeHeight!==el.offsetHeight){
    const indicators=el.closest('.b2-panel').querySelector('[data-pager="b2-ind"]')
    if(indicators)layoutPager(indicators)
  }
  if(window.scrollX!==pageX||window.scrollY!==pageY)window.scrollTo(pageX,pageY)
}
function queueStatementSize(el) {
  if(!(el?.hasAttribute('data-rowtext')||el?.hasAttribute('data-draft')))return
  statementQueue.add(el)
  if(!statementFrame)statementFrame=requestAnimationFrame(()=>{
    statementFrame=0
    const fields=[...statementQueue];statementQueue.clear()
    fields.forEach(sizeStatement)
  })
}
function watchStatementSizes() {
  if(!statementObserver&&typeof ResizeObserver!=='undefined')statementObserver=new ResizeObserver(entries=>{
    for(const entry of entries){const el=entry.target,width=el.clientWidth
      if(statementWidths.get(el)!==width){statementWidths.set(el,width);queueStatementSize(el)}
    }
  })
  root.querySelectorAll('[data-rowtext],[data-draft]').forEach(el=>{
    sizeStatement(el);statementWidths.set(el,el.clientWidth);statementObserver?.observe(el)
  })
}
function resizeStatements(){root?.querySelectorAll('[data-rowtext],[data-draft]').forEach(queueStatementSize)}

export function renderShell(element) {
  statementObserver?.disconnect();statementQueue.clear()
  root=element
  if(!initialized){initialized=true;if(S.hasSaved())S.loadSaved();if(!m())S.startWorkspace();S.state.view='landing'}
  const before=selectorFor(document.activeElement)
  if(S.tabConflict && ui.dismissedConflict!==S.tabConflict.raw && ui.modal?.kind!=='conflict')ui.modal={kind:'conflict'}
  const v=view(),working=v!=='home'
  root.innerHTML=`<div class="lmb ${working?'is-working':'is-home'}">
    <div class="app-screen" ${ui.modal?'inert':''}>
    <header class="app-header">${b('<span class="brand-mark" aria-hidden="true"><i></i><i></i><i></i></span><span>Community <br>Project <br>Mapper<small class="app-version">V4.0</small></span>','home','brand')}
    <nav class="header-actions" aria-label="Workspace tools">${b('Navigation','nav','nav-toggle',`aria-expanded="${ui.nav}" aria-controls="model-nav"`)}${titlebar()}<div class="save-tools">${b(ICON.save,'save','save-button icon-button','aria-label="Save Editable File" title="Save Editable File"')}${saveStatus()}</div></nav></header>
    <div class="workspace">${sidebar(v)}<main class="main ${v==='home'?'home-main':''} ${v==='build'?'b2-main':''}">${notices()}${v==='home'?home():v==='glossary'?glossary():v==='results-library'?resultsLibrary():build2()}</main></div>
    </div>${ui.modal?modal():''}<input type="file" data-project-file accept=".json,application/json" hidden><input type="file" data-library-file accept=".json,.js,application/json,text/javascript" hidden>
    <div class="sr-only" data-live role="status" aria-live="polite"></div>
  </div>`
  if(!root.dataset.workspaceWired){root.dataset.workspaceWired='1';root.addEventListener('click',onClick);root.addEventListener('input',onInput);root.addEventListener('change',onChange);root.addEventListener('keydown',onKey);document.addEventListener('keydown',event=>{if(!event.composedPath().includes(root))onKey(event)});root.addEventListener('pointerdown',onDragStart);root.addEventListener('click',event=>{if(dragJustEnded){dragJustEnded=false;event.stopPropagation();event.preventDefault()}},true);root.addEventListener('toggle',onToggle,true);root.addEventListener('focusin',event=>queueStatementSize(event.target));root.addEventListener('focusout',event=>queueStatementSize(event.target));window.addEventListener('resize',resizeStatements);window.addEventListener('resize',()=>{fitAll();layoutPagers()});window.addEventListener('beforeprint',()=>{ui.printing=true;root.querySelectorAll('[data-fit] svg').forEach(el=>['width','height','max-width'].forEach(k=>el.style.removeProperty(k)))});window.addEventListener('afterprint',()=>{ui.printing=false;fitAll()})}
  if(before){const target=root.querySelector(before);target?.focus({preventScroll:true})}
  if(ui.modal && (!document.activeElement || !root.querySelector('[role=dialog]')?.contains(document.activeElement)))focusDialog()
  watchStatementSizes();fitAll();layoutPagers();requestAnimationFrame(()=>{fitAll();layoutPagers()})
}
function sidebar(v){return `<nav class="sidebar ${ui.nav?'is-open':''}" id="model-nav" aria-label="Model Navigation">${[['Overview','home','home'],['Build','view:build2','build']].map(([text,act,id])=>b(text,act,v===id?'current':'',v===id?'aria-current="page"':'')).join('')}<div class="nav-models"><h2>Models</h2>${b('Open Existing','open')}${b('Start New','new')}</div><div class="nav-resources"><h2>Resources</h2>${b('Glossary','glossary',v==='glossary'?'current':'',v==='glossary'?'aria-current="page"':'')}${b(e(RESULTS_TITLE),'results-library',v==='results-library'?'current':'',v==='results-library'?'aria-current="page"':'')}${b('Feedback *','feedback')}${b('Bug Report *','bug-report')}</div><p class="nav-credit">Design and development by M&amp;E Studio (Logic Lab, LLC)</p></nav>`}
function titlebar(){return `<label class="titlebar"><input aria-label="Model name" data-focus="title" data-title value="${attr(m().title)}" placeholder="Name your model" title="Click to rename your model">${ICON.edit}</label>`}
// Work saves itself in this browser; the top-bar button makes the portable copy obvious.
function saveStatus(){return `<span class="save-status ${S.storageFailed()?'fail':S.saveStatusText().startsWith('✓ Changes')?'saved':''}" data-role="save" role="status" aria-live="polite" title="Browser autosave stays on this device. Save file downloads a portable editable copy.">${e(S.saveStatusText())}</span>`}
function notices(){const recovery=S.getSavedRecovery();return `${recovery?`<div class="notice warning" role="alert">The previous autosave could not be opened. It is being kept unchanged. Save your current work to a file until you choose to replace it.<div class="actions">${b('Download Previous Autosave','recover-saved')}${b('Use Current Model For Autosave','replace-saved','text-button')}</div></div>`:`<div class="notice warning" data-storage-notice role="alert" ${!S.storageFailed()||S.tabConflict?'hidden':''}>Browser autosave is unavailable or full. Keep your work by saving an editable file. ${b('Save Editable File','save')}</div>`}${S.tabConflict&&!ui.modal?`<div class="notice warning" role="alert">Another tab saved a different version. Your changes stay here until you choose. ${b('Review Versions','review-conflict','text-button')} ${b('Save Editable File','save','text-button')}</div>`:''}${LIBRARY.warning?`<div class="notice warning" role="alert">${e(LIBRARY.warning)}</div>`:''}${ui.notice?`<div class="notice ${ui.error?'warning':''}" role="${ui.error?'alert':'status'}">${e(ui.notice)}${b('Dismiss','dismiss','text-button')}</div>`:''}`}
function overviewGraphic(){const defaultLabels=(PRESETS.find(p=>p.id==='gac-5')||PRESETS[0]).levels.slice().sort((a,b)=>a.order-b.order).map(l=>l.label);const C=['#8A5DC0','#477FCC','#489C94','#7D972C','#C86E29'],X=i=>i*148,W=128,H=84,Y=[40,150,260],arrow=(x1,y,x2)=>`<path d="M${x1} ${y}H${x2-3}M${x2-10} ${y-6}L${x2-2} ${y}L${x2-10} ${y+6}" />`,card=(i,r)=>`<g><rect x="${X(i)}" y="${Y[r]}" width="${W}" height="${H}" rx="8" fill="#fff"/><rect x="${X(i)+12}" y="${Y[r]+16}" width="5" height="${H-32}" rx="2.5" fill="${C[i]}"/><rect x="${X(i)+28}" y="${Y[r]+18}" width="88" height="9" rx="4.5" fill="#d4dae0"/><rect x="${X(i)+28}" y="${Y[r]+37}" width="88" height="9" rx="4.5" fill="#d4dae0"/><rect x="${X(i)+28}" y="${Y[r]+56}" width="64" height="9" rx="4.5" fill="#d4dae0"/></g>`;const tabs=C.map((c,i)=>`<rect x="${X(i)}" y="0" width="${W}" height="28" rx="10" fill="${c}"/>`).join(''),r1=[0,1,2,3,4].map(i=>card(i,0)).join(''),r2=[0,1,2,3].map(i=>card(i,1)).join(''),r3=card(1,2);const a1=[0,1,2,3].map(i=>arrow(X(i)+W,Y[0]+H/2,X(i+1))).join(''),a2=[0,1,2].map(i=>arrow(X(i)+W,Y[1]+H/2,X(i+1))).join('');const up=(x,y1,y2,xe)=>`<path d="M${x} ${y1}H${xe}V${y2+3}M${xe-6} ${y2+10}L${xe} ${y2+2}L${xe+6} ${y2+10}" />`;const feeds=up(X(3)+W,Y[1]+H/2,Y[0]+H,X(4)+W/2)+up(X(1)+W,Y[2]+H/2,Y[1]+H,X(2)+W/2);return `<div class="overview-panel" aria-hidden="true"><svg class="overview-graphic" viewBox="0 0 720 344" focusable="false">${tabs}${r1}${r2}${r3}<g fill="none" stroke="#b9c4d2" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">${a1}${a2}${feeds}</g></svg><p class="overview-side">Every model is different, but most have the same five columns: ${e(defaultLabels.slice(0,-1).join(', '))} and ${e(defaultLabels.at(-1))}. See Resources on the left to learn more about each one.</p></div>`}
function home(){const hasWork=S.modelHasContent()||Object.values(m().drafts||{}).some(t=>String(t).trim());return `<section class="home"><div class="home-card"><div class="home-copy"><h1>Project Mapping Steps</h1><p class="home-welcome">Welcome to the Community Project Mapper. This tool helps community members connect the dots between inspiration and results. Each colored section of the model has its own purpose. Work through one section at a time. It doesn't have to be perfect. Just start heading in the right direction, and you'll have a chance to come back and refine your vision.</p><ol class="start-steps">${[['Build Your Model','Fill in information about your program and add the connections between sections. Examples are included to get you started.'],['Review Your Model','Now that you have the big picture laid out, go back to review your statements and adjust them as needed.'],['Choose Indicators','Pick indicators that show whether your outcomes are happening. For each one, note where the data comes from and how often you will collect it.'],['Download and Track','Download your files to start tracking. View and use the model you built to keep up with the progress you are making.']].map(([title,text],i)=>`<li><div class="step-heading"><span class="step-number">${i+1}</span><h2>${title}</h2></div><p>${text}</p></li>`).join('')}</ol></div>${overviewGraphic()}<div class="actions home-actions">${b(hasWork?'Continue Building':'Start Building',hasWork?'continue':'start','primary')}${b('See Examples','examples','text-button')}</div></div></section>`}
function glossary(){return `<section class="glossary"><h1>Glossary</h1><p class="glossary-intro">Short definitions of the words used in this tool.</p><div class="pager-wrap"><dl class="pager-host glossary-list" data-pager="glossary">${GLOSSARY.map(([t,d,x])=>`<div class="glossary-term" data-page-item><dt>${e(t)}</dt><dd>${e(d)}</dd>${x?`<dd class="glossary-example">Example: ${e(x)}</dd>`:''}</div>`).join('')}</dl><div class="pager-ctl" data-pager-ctl="glossary" hidden></div></div></section>`}

const RESULTS_TITLE = 'Library: Results & Indicators'
const resultLevel = source => levels().find(level => level.dataLevelIds.includes(source.levelId))

function libraryResultIndicators(source, library) {
  if (!S.allowsIndicators(resultLevel(source).id)) return []
  const sourceText = source.text.trim().toLowerCase()
  const aliases = library.models.flatMap(model => model.rows).filter(row =>
    row.levelId === source.levelId && row.text.trim().toLowerCase() === sourceText
  )
  const refs = new Map()
  for (const { id } of [source, ...aliases]) {
    const links = library.spine[id]
    for (const { indicatorId } of Array.isArray(links) ? links : []) {
      if (!refs.has(indicatorId)) refs.set(indicatorId, new Set())
      refs.get(indicatorId).add(id)
    }
  }
  return [...refs].map(([id, sources]) => ({
    indicator: library.indicators.find(indicator => indicator.id === id),
    sources: [...sources],
  })).filter(({ indicator }) => indicator)
}

function resultAlreadyAdded(source, level) {
  return rows(level.id).some(row => row.statementId === source.id || row.text === source.text)
}

function resultDetail(source, library) {
  const level = resultLevel(source)
  const added = resultAlreadyAdded(source, level)
  const indicators = libraryResultIndicators(source, library)
  const list = indicators.map(({ indicator, sources }) => `<article class="library-result-indicator" data-page-item data-library-indicator="${attr(indicator.id)}" data-library-source-ids="${attr(sources.join(' '))}"><h3>${e(indicator.statement)}</h3><dl><dt>Data Source</dt><dd>${e(indicator.dataSource || 'Not Specified')}</dd><dt>Collection Method</dt><dd>${e(indicator.collectionMethod || 'Not Specified')}</dd></dl></article>`).join('')
  return `<section class="library-result-detail" data-library-detail="${attr(source.id)}"><div class="library-result-actions">${b(ui.results.indicator?'Back To Indicator':'Back To Results','library-back','text-button')}${b(added?'Added To Model':'Add To Model','library-add:'+source.id,added?'added-button':'primary',added?'disabled':'')}</div><p class="library-result-meta">${e(menuCase(S.levelLabel(level)))}${source.sector?' · '+e(prettySlug(source.sector)):''}</p><h2 tabindex="-1">${e(source.text)}</h2><h3>Indicators</h3>${list?pagerWrap('library-detail',list,'library-result-indicators'):`<p>${e(level.allowIndicators ? 'No library indicators are available for this statement.' : ACTIVITY_MEASURE_GUIDANCE)}</p>`}</section>`
}

const indicatorLevel = indicator => levels().find(level => level.allowIndicators && level.dataLevelIds.includes(indicator.levelId))
const LIBRARY_KINDS = [['all', 'All'], ['results', 'Results'], ['indicators', 'Indicators']]
const countOf = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

function indicatorDetail(indicator, library) {
  const level = indicatorLevel(indicator)
  const measured = library.statements.filter(source => libraryResultIndicators(source, library).some(x => x.indicator.id === indicator.id))
  const eligible = m().rows.filter(r => r.text.trim() && S.allowsIndicators(r.levelId) && lvl(r.levelId).dataLevelIds.includes(indicator.levelId))
  const open = eligible.filter(r => !r.indicators.some(x => x.sourceId === indicator.id))
  const add = open.length
    ? `<div class="library-indicator-add"><label><span>Add To This Result In Your Model</span><select data-indicator-target="${attr(indicator.id)}">${open.map(r => option(r.id, r.text, open[0].id)).join('')}</select></label>${b('Add To Model', 'library-indicator-add:' + indicator.id, 'primary')}</div>`
    : eligible.length
      ? `<div class="library-indicator-add">${b('Added To Model', 'library-indicator-add:' + indicator.id, 'added-button', 'disabled')}</div>`
      : `<p class="library-indicator-none">To add this indicator, first add a result at the ${e(menuCase(S.levelLabel(level)))} level to your model. You can open one below.</p>`
  const list = measured.map(source => b(
    `<span class="library-result-meta">${e(menuCase(S.levelLabel(resultLevel(source))))} · Result</span><span>${e(source.text)}</span>`,
    'library-result:' + source.id, 'library-result-button', `data-page-item data-library-result="${attr(source.id)}"`
  )).join('')
  return `<section class="library-result-detail" data-library-indicator-detail="${attr(indicator.id)}"><div class="library-result-actions">${b('Back To Results', 'library-back', 'text-button')}</div><p class="library-result-meta">${e(menuCase(S.levelLabel(level)))} · Indicator${indicator.sector ? ' · ' + e(prettySlug(indicator.sector)) : ''}</p><h2 tabindex="-1">${e(indicator.statement)}</h2><dl class="library-indicator-facts"><dt>Data Source</dt><dd>${e(indicator.dataSource || 'Not Specified')}</dd><dt>Collection Method</dt><dd>${e(indicator.collectionMethod || 'Not Specified')}</dd></dl>${add}${list ? `<h3>Results It Measures</h3>${pagerWrap('library-detail', list, 'library-result-list')}` : ''}</section>`
}

function resultsLibrary() {
  const settings = ui.results, library = currentLibrary()
  const selected = library.statements.find(s => s.id === settings.selected)
  const options = settings.options ? `<div class="library-source-options" id="library-source-options"><p>${e(LIBRARY.name || 'Built-In Library')}</p><div class="actions">${b('Choose Library File','library-load','text-button compact')}${LIBRARY.source==='built-in'?'':b('Use Built-In Library','library-builtin','text-button compact')}${LIBRARY.folderAvailable&&LIBRARY.source!=='folder'?b('Use Folder Library','library-folder','text-button compact'):''}</div></div>` : ''
  const controls = settings.options ? ' aria-controls="library-source-options"' : ''
  const heading = `<div class="results-library-header"><h1>${e(RESULTS_TITLE)}</h1>${b('Library Options','library-options','text-button compact',`aria-expanded="${settings.options}"${controls}`)}</div>${options}`
  if (selected) return `<section class="results-library">${heading}${resultDetail(selected,library)}</section>`
  const indicator = library.indicators.find(i => i.id === settings.indicator)
  if (indicator && indicatorLevel(indicator)) return `<section class="results-library">${heading}${indicatorDetail(indicator,library)}</section>`
  const kind = settings.kind

  const level = settings.levelId ? lvl(settings.levelId) : null
  const query = settings.query.trim().toLowerCase()
  const statements = kind === 'indicators' ? [] : library.statements.filter(source =>
    (!level || level.dataLevelIds.includes(source.levelId)) &&
    (!settings.sector || source.sector === settings.sector) &&
    (!query || source.text.toLowerCase().includes(query) ||
      (kind === 'all' && libraryResultIndicators(source, library).some(({ indicator }) => indicator.statement.toLowerCase().includes(query))))
  )
  const indicators = kind === 'results' ? [] : library.indicators.filter(i =>
    indicatorLevel(i) &&
    (!level || level.dataLevelIds.includes(i.levelId)) &&
    (!settings.sector || i.sector === settings.sector) &&
    (!query || i.statement.toLowerCase().includes(query))
  )
  // By level; within a level the results come first, then the indicators.
  const matches = [
    ...statements.map(source => ({ order: resultLevel(source).order, source })),
    ...indicators.map(i => ({ order: indicatorLevel(i).order, indicator: i })),
  ].sort((a,b) => a.order-b.order || !!a.indicator-!!b.indicator)
  const tabs = [{ id: '', text: 'All Levels' }, ...levels().map(l => ({ id: l.id, text: menuCase(S.levelLabel(l)) }))]
  const list = matches.map(({ source, indicator: i }) => source ? b(
    `<span class="library-result-meta">${e(menuCase(S.levelLabel(resultLevel(source))))} · Result</span><span>${e(source.text)}</span>`,
    'library-result:'+source.id, 'library-result-button', `data-page-item data-library-result="${attr(source.id)}"`
  ) : b(
    `<span class="library-result-meta">${e(menuCase(S.levelLabel(indicatorLevel(i))))} · Indicator</span><span>${e(i.statement)}</span>`,
    'library-indicator-result:'+i.id, 'library-result-button is-indicator', `data-page-item data-library-indicator-result="${attr(i.id)}"`
  )).join('')
  const groups = tabs.map(tab => b(e(tab.text),'library-level:'+tab.id,tab.id===settings.levelId?'current':'',`aria-pressed="${tab.id===settings.levelId}"`)).join('')
  const kinds = `<fieldset class="library-kind"><legend class="sr-only">Show In The Library</legend>${LIBRARY_KINDS.map(([id,text]) => `<label><input type="radio" name="library-kind" data-library-kind="${id}" value="${id}" ${kind===id?'checked':''}><span>${text}</span></label>`).join('')}</fieldset>`
  const count = [kind === 'indicators' ? '' : countOf(statements.length,'result'), kind === 'results' ? '' : countOf(indicators.length,'indicator')].filter(Boolean).join(', ')
  const searchLabel = { all: 'Search Results And Indicators', results: 'Search Results', indicators: 'Search Indicators' }[kind]
  const none = { all: 'No results or indicators match these filters.', results: 'No results match these filters.', indicators: level && !level.allowIndicators ? ACTIVITY_MEASURE_GUIDANCE : 'No indicators match these filters.' }[kind]
  return `<section class="results-library">${heading}${kinds}<div class="level-filter-cards library-level-filters" role="group" aria-label="Filter By Level">${groups}</div><div class="results-library-filters"><label><span>${searchLabel}</span><input type="search" data-library-search value="${attr(settings.query)}"></label><label><span>Sector</span><select data-library-sector>${option('','All Sectors',settings.sector)}${getSectors().map(s=>option(s.id,prettySlug(s.id),settings.sector)).join('')}</select></label></div><p class="library-result-count" role="status">${count}</p>${list?pagerWrap('library-results',list,'library-result-list'):`<p>${none}</p>`}</section>`
}

function exampleModel(ex){return {...ex,presetId:m().presetId,labelOverrides:{...m().labelOverrides},rows:ex.rows.map(r=>({...r,levelId:levels().find(l=>l.dataLevelIds.includes(r.levelId))?.id||r.levelId,from:r.from||[]}))}}
function shortExampleName(ex){const names=['Financial coaching','Homebuyer readiness','Downtown renewal','Small business','Workforce training'];return menuCase(names[EXAMPLE_MODELS.findIndex(x=>x.id===ex.id)]||ex.title.split(/\s+/).slice(0,3).join(' '))}
function examplePreview(d){const ex=EXAMPLE_MODELS.find(x=>x.id===d.id);if(!ex)return dialogFrame('Examples','<p>No example is available in this library.</p>',b('Done','close','primary'));const model=exampleModel(ex),built=buildDiagramSvg(model,{width:1240});return `<div class="modal-shade"><section class="modal example-modal" role="dialog" aria-modal="true" aria-label="Example logic models"><header class="example-toolbar"><nav aria-label="Example models">${EXAMPLE_MODELS.map(x=>b(e(shortExampleName(x)),'example:'+x.id,x.id===d.id?'current':'',`aria-pressed="${x.id===d.id}"`)).join('')}</nav>${b(ICON.x,'close','icon-button','aria-label="Close examples" data-cancel')}</header><div class="modal-body"><div class="example-preview"><aside class="example-narrative" aria-label="Example narrative and statements">${pagerWrap('ex-narr-'+ex.id,levels().map(l=>`<section data-page-item><h3>${e(menuCase(S.levelLabel(l)))}</h3>${model.rows.filter(r=>r.levelId===l.id).map(r=>`<p>${e(r.text)}</p>`).join('')||'<p>No statement in this example.</p>'}</section>`).join(''))}</aside><section class="example-visual" aria-label="Full example logic model"><div class="example-visual-heading"><h3>${e(shortExampleName(ex))}</h3>${b(ui.exampleFit?'Readable Size':'Fit Whole Model','example-zoom','text-button',`aria-pressed="${!!ui.exampleFit}"`)}</div>${ui.exampleFit?'':'<p class="diagram-scroll-hint">Scroll across to explore the model.</p>'}<div class="example-diagram fit-box ${ui.exampleFit?'is-fit':''}" data-fit="example" tabindex="0" aria-label="Example diagram"><div class="fit-inner">${built.svg}</div></div></section></div></div><footer class="modal-actions actions">${b('Use This Example','use-example:'+ex.id,'primary')}${b('Done','close','text-button')}</footer></section></div>`}
function modelWithDrafts(){return {...m(),rows:[...m().rows,...Object.entries(m().drafts||{}).filter(([,text])=>String(text).trim()).map(([levelId,text])=>({id:'draft-'+levelId,levelId,text,from:[],indicators:[]}))]}}
// A connection runs from one section to the next, and also from Outputs to
// Longer-Term Outcomes, the one other pair the shipped examples use.
function laneOf(r){return S.activeLevels().findIndex(l=>l.id===r?.levelId)}
function isNextLane(source,target){const a=laneOf(source),b=laneOf(target);return a>=0&&b===a+1}
function canConnect(source,target){return isNextLane(source,target)||source?.levelId==='L2'&&target?.levelId==='L4'}
function connectTargets(sourceId){const source=row(sourceId);if(!source)return null;return new Set(m().rows.filter(r=>canConnect(source,r)).map(r=>r.id))}
function splitEdge(key){const source=m().rows.slice().sort((a,b)=>b.id.length-a.id.length).find(r=>key.startsWith(r.id+':'));return source?[source.id,key.slice(source.id.length+1)]:key.split(':')}
function onBuild(){return !!root?.querySelector('[data-b2-canvas]')}
function connectionTools(){const source=row(ui.connectSource);return `<div class="connection-tools"><p><strong>To Add A Connection:</strong> Choose the first card, then a card in the next section.<br><strong>To Remove A Connection:</strong> Choose the same two cards again.</p>${source?`<p class="connection-source">Connecting From: ${e(source.text)}</p>${b('Cancel Connection','connect-cancel','text-button')}`:''}<span class="connection-notice" role="status">${e(ui.connectNotice||'')}</span></div>`}
function updateLiveModel(){fitAll();const tools=root.querySelector('[data-connection-tools]');if(tools)tools.innerHTML=connectionTools();syncBuildPreview()}
function syncBuildPreview(){fitAll()}
function singularLevel(id){return ({L1:'Activity',L2:'Output',L3:'Short-Term Outcome',L4:'Longer-Term Outcome',L5:'Community Outcome'})[id]||label(id)}
function withArticle(text){return (/^[AEIOU]/i.test(text)?'An ':'A ')+text}


function b2Form(){const id=activeLevel(),r=ui.b2Edit&&row(ui.b2Edit);
if(ui.connections)return `<div class="b2-form"><h1>Connect Your Model</h1><div data-connection-tools>${connectionTools()}</div></div>`
if(r)return `<div class="b2-form"><h1>Edit ${e(singularLevel(r.levelId))}</h1><label><span>${e(singularLevel(r.levelId))} <span class="required" aria-label="Required">*</span></span><textarea data-rowtext="${attr(r.id)}" rows="2">${e(r.text)}</textarea></label><div class="actions">${b('Done','b2-add:'+r.levelId,'primary')}${b('Delete','delete-row:'+r.id,'danger-button')}</div>${b2OutcomeFocus(r)}</div>`
const level=lvl(id),guidance=level.dataLevelIds.includes('L2')?level.definition:'Click a lane header to change section.'
 return `<div class="b2-form"><h1>Add ${e(withArticle(singularLevel(id)))}</h1><p class="composer-guidance">${e(guidance)}</p><div class="b2-tools">${b('Search Examples','statements:'+id,'text-button')}${b('Connect Cards','b2connections','text-button')}</div>${newStatement(id)}</div>`}
function b2OutcomeFocus(r) {
  const max = lvl(r.levelId).recommendedMax
  if (max == null) return ''
  const guidance = S.priorityCount(r.levelId) > max ? COPY.nudge.warning : COPY.nudge.starHint
  return `<div class="b2-outcome-focus">${b(ICON.star + ' ' + e(COPY.nudge.starLabel), 'b2-priority:' + r.id, 'text-button compact outcome-star', `aria-pressed="${r.priority}"`)}<p>${e(guidance)}</p></div>`
}
function b2Indicators() {
  const r = !ui.connections && ui.b2Edit && row(ui.b2Edit)
  if (!r) return `<section class="b2-indicators" aria-label="Indicators"><h2>Indicators</h2><p class="composer-guidance">Select an Output or Outcome card to add indicators.</p></section>`
  const allowed = S.allowsIndicators(r.levelId)
  const stars = r.indicators.filter(i => i.priority).length
  const list = r.indicators.map((i, index) => {
    const indicator = i.statement || 'Untitled Indicator'
    const key = r.id + ':' + index
    return `<li data-page-item>${b(e(indicator), 'b2-check-data:' + key, 'text-button b2-ind-name', `aria-label="Check Data for ${attr(indicator)}" title="${attr(indicator)}"`)}<span class="b2-ind-actions">${b(ICON.star, 'ind-priority:' + key, 'icon-button ind-star', `aria-pressed="${i.priority}" aria-label="Priority Indicator" title="${i.priority ? 'Priority Indicator' : 'Mark As Priority'}"`)}${b('Edit', 'indicator:' + key, 'text-button compact')}</span></li>`
  })
  const focus = stars > COPY.nudge.indicatorMax ? COPY.nudge.indicatorWarning : COPY.nudge.indicatorHint
  const guidance = allowed ? `<p class="b2-ind-prompts"><span><strong>Focus:</strong> ${e(focus)}</span><span><strong>Feasibility:</strong> ${r.indicators.length ? 'Select an indicator to check its data.' : 'Check whether you already collect the data.'}</span></p>` : `<p class="composer-guidance">Select a linked Output card on the Canvas to view its indicators.</p>`
  const addControls = allowed ? `<label class="b2-own"><span>Add your own</span><span class="b2-own-row"><input data-b2-own="${attr(r.id)}" aria-label="Add your own indicator">${b('Add','b2-own:'+r.id)}</span></label>${b('See examples','b2-examples:'+r.id,'text-button')}` : ''
  return `<section class="b2-indicators" aria-label="Indicators"><h2>Indicators</h2>${guidance}${list.length ? `<div class="pager-wrap b2-ind-pager"><ul class="pager-host b2-ind-list" data-pager="b2-ind">${list.join('')}</ul><div class="pager-ctl" data-pager-ctl="b2-ind" hidden></div></div>` : ''}${addControls}</section>`
}
function b2DataSelection() {
  const r = !ui.connections && row(ui.b2Edit)
  const index = r ? r.indicators.findIndex(i => i.id === ui.b2Data) : -1
  return index >= 0 ? { r, index } : null
}
function b2Feasibility({ r, index }) {
  const i = r.indicators[index]
  return `<section class="b2-feasibility" aria-label="Indicator Feasibility">${b('Back To Indicators','b2-back-indicators','text-button compact')}<h1 tabindex="-1">Indicator Feasibility</h1><p class="b2-data-statement" title="${attr(i.statement)}"><strong>${e(i.statement || 'Untitled Indicator')}</strong></p><dl><dt>Data Source</dt><dd>${e(i.dataSource || 'Not Specified')}</dd><dt>Collection Method</dt><dd>${e(i.collectionMethod || 'Not Specified')}</dd></dl>${collectionPrompt(r, index, true)}${b('Edit Indicator','indicator:'+r.id+':'+index,'text-button compact')}</section>`
}
function b2Opts(w){const model=modelWithDrafts(),hasRows=model.rows.some(r=>r.text.trim()),conn=ui.connections;return {model,opts:{width:Math.max(w,760),minLaneW:170,crossPad:22,minHeight:fitMode()?300:520,maxCardLines:fitMode()?14:0,blank:!hasRows,laneAdd:'b2-add',levelAction:'b2-lane',levelActionLabel:'Choose Section',laneChecks:true,activeLevel:conn?'':activeLevel(),cardAction:conn?'connect-box':'b2-edit',editAction:conn?'':'details',selectedId:conn?ui.connectSource:ui.b2Edit,connectTargets:conn&&ui.connectSource?connectTargets(ui.connectSource):ui.dragSource?connectTargets(ui.dragSource):null,edgeAction:'edge-select',selectedEdge:ui.selectedEdge}}}
// One screen. Build holds the canvas, the indicator table (Canvas | Table) and one tool bar.
const pane=()=>ws().buildPane==='table'?'table':'canvas'
function b2Toolbar(){const t=pane()==='table',full=!!ui.b2Full;return `<div class="b2-canvas-bar" role="toolbar" aria-label="Model Tools"><div class="segments b2-pane-toggle" role="group" aria-label="Show">${b('Canvas','b2-pane:canvas','',`aria-pressed="${!t}"`)}${b('Table','b2-pane:table','',`aria-pressed="${t}"`)}</div><div class="b2-tool-actions">${b('Export','exports','primary')}${b('Save','save')}${b(full?'Exit Full Screen':'Full Screen','b2-full','b2-full-button',`aria-pressed="${full}"`)}</div></div>`}
function build2(){if(ui.b2Edit&&!row(ui.b2Edit))ui.b2Edit=null;const t=pane()==='table',data=b2DataSelection();return `<div class="b2-layout"><section class="b2-panel${ui.b2Edit&&!ui.connections?' is-editing':''}" aria-label="Form">${data ? b2Feasibility(data) : b2Next()+b2Form()+b2Indicators()}</section><div class="b2-stage${ui.b2Full?' is-full':''}">${b2Toolbar()}${t?indicatorTable():`<section class="b2-canvas fit-box" data-b2-canvas data-fit="b2" aria-label="Logic Model Canvas" tabindex="0"><div class="fit-inner" data-b2-diagram></div></section>`}</div></div>`}
// The panel hint names the next step, from the model state.
function b2Next(){const named=m().rows.filter(r=>r.text.trim()),c=reviewIssues(),bare=named.filter(r=>S.allowsIndicators(r.levelId)&&!r.indicators.length);let text,act='',btn='';
if(c.missing.length){text='repair imported connections.';act='repair-missing';btn='Repair'}
else if(c.empty.length){const l=c.empty[0];text=`add ${withArticle(singularLevel(l.id)).toLowerCase()}.`;act='b2-go-lane:'+l.id;btn='Go'}
else if(c.unlinked.length){text=`connect your cards. ${c.unlinked.length} ${c.unlinked.length===1?'card has':'cards have'} no connection.`;act='b2connections';btn='Connect'}
else if(bare.length){text=`add indicators. ${bare.length} ${bare.length===1?'card has':'cards have'} none.`;act='b2-go-edit:'+bare[0].id;btn='Go'}
else if(c.incomplete.length){text='finish indicator details (data source and method).';act='incomplete';btn='Go'}
else text='export your model.',act='exports',btn='Export'
return `<p class="b2-next" data-next-step><strong>Next step:</strong> ${e(text)}${act?' '+b(btn,act,'text-button compact'):''}</p>`}
// FX-23: no scrolling. Diagrams zoom to fit their box; long lists are paged inside the view.
const FIT_MQ='(min-width:1000px) and (min-height:600px)';
function fitMode(){return matchMedia(FIT_MQ).matches}
const FIT={
 example:{build:w=>{const ex=EXAMPLE_MODELS.find(x=>x.id===ui.modal?.id);return buildDiagramSvg(exampleModel(ex),{width:w})},natural:()=>1240},
 b2:{build:w=>{const o=b2Opts(w);return buildDiagramSvg(o.model,o.opts)},natural:w=>Math.max(w,760)},
}
function fitAll(){root?.querySelectorAll('[data-fit]').forEach(fitOne)}
function fitOne(box){if(ui.printing)return;const spec=FIT[box.dataset.fit],inner=box.firstElementChild;if(!spec||!inner)return;const fm=fitMode();box.classList.toggle('fit-natural',!fm);
 const bw=box.clientWidth,bh=box.clientHeight;if(!bw||(fm&&!bh))return;
 if(!fm){inner.innerHTML=spec.build(spec.natural?spec.natural(bw):bw).svg;box.dataset.scale='1';return}
 const n=levels().length,k=Math.min(n,(spec.focus&&spec.focus())||n),frac=k/n;let w=bw/frac,out=spec.build(w),s=1;
 for(let i=0;i<5;i++){s=Math.min(1,bh/out.height,bw/(out.width*frac));if(s>=.999||i===4)break;const nw=bw/(frac*s);if(Math.abs(nw-w)<3)break;w=nw;out=spec.build(w)}
 s=Math.min(1,bh/out.height,bw/(out.width*frac));
 const laneW=out.width/n,idx=Math.max(0,levels().findIndex(l=>l.id===activeLevel())),x0=k<n?Math.min(idx,n-k)*laneW:0,vw=out.width*frac;
 const svg=out.svg.replace(/^(<svg[^>]*?) width="[\d.]+" height="[\d.]+" viewBox="[^"]*"/,(_,a)=>`${a} width="${(vw*s).toFixed(1)}" height="${(out.height*s).toFixed(1)}" viewBox="${x0} 0 ${vw} ${out.height}"`);
 inner.innerHTML=svg;const el=inner.firstElementChild;if(el){el.style.setProperty('width',(vw*s).toFixed(1)+'px','important');el.style.setProperty('height',(out.height*s).toFixed(1)+'px','important');el.style.setProperty('max-width','none','important')}box.dataset.scale=s.toFixed(2)}
// Pager: [data-pager=key] holds [data-page-item] children. Items that do not fit move to the next page.
function pagerWrap(key,inner,cls=''){return `<div class="pager-wrap"><div class="pager-host ${cls}" data-pager="${attr(key)}">${inner}</div><div class="pager-ctl" data-pager-ctl="${attr(key)}" hidden></div></div>`}
function isFull(it){return it.hasAttribute('data-page-full')||!!it.querySelector('details[open][data-example-statements]')}
function layoutPagers(){if(!root)return;const hosts=[...root.querySelectorAll('[data-pager]')];for(const h of hosts)layoutPager(h)}
// Glossary: the largest text (16 to 26px) at which every term fits on one page.
// If 16px still does not fit, the pager splits the list as before.
function fitGlossary(host,ctl){host.style.fontSize='';if(!fitMode()||!host.getClientRects().length)return
 if(ctl)ctl.hidden=true
 for(let size=26;size>=16;size--){host.style.fontSize=size+'px';if(host.scrollHeight<=host.clientHeight+1)return}}
function layoutPager(host){const key=host.dataset.pager,ctl=host.parentElement.querySelector(`[data-pager-ctl="${CSS.escape(key)}"]`),items=[...host.querySelectorAll('[data-page-item]')].filter(i=>i.closest('[data-pager]')===host);
 const show=()=>{host.classList.remove('is-tight');items.forEach(i=>{i.style.display='';i.style.height='';i.classList.remove('page-alone')})};show();
 if(key==='glossary')fitGlossary(host,ctl);
 if(!fitMode()||!items.length){if(ctl)ctl.hidden=true;return}
 if(!host.getClientRects().length)return;
 const calc=H=>{if(H<20&&key!=='b2-ind')return [items.map((_,i)=>i)];const hr=host.getBoundingClientRect(),pages=[],base0=Math.max(0,items[0].getBoundingClientRect().top-hr.top);let cur=null,start=0;
  items.forEach((it,i)=>{const r=it.getBoundingClientRect(),top=r.top-hr.top,bottom=r.bottom-hr.top;if(isFull(it)){pages.push([i]);cur=null;return}if(!cur||(bottom-start>H-base0+.5&&top>start+1)){cur=[i];start=top;pages.push(cur)}else cur.push(i)});return pages}
 // Measure the space without controls first, then reserve their full height for a multi-page list.
 let pages=calc(host.clientHeight+(ctl?.offsetHeight||0));
 if(ctl){
  ctl.hidden=pages.length<=1
  if(!ctl.hidden){
   if(!ctl.firstChild)ctl.innerHTML=`${b('Previous','page:'+key+':-1','text-button compact')}<span class="pager-count" role="status"></span>${b('Next','page:'+key+':1','text-button compact')}`
   pages=calc(host.clientHeight)
  }
 }
 ui.pagerSig=ui.pagerSig||{};ui.pages=ui.pages||{};const sig=items.length+'|'+(items[0]?.textContent||'').slice(0,40);if(ui.pagerSig[key]!==sig){ui.pagerSig[key]=sig;ui.pages[key]=0}
 const activeItem=key==='b2-ind'?items.findIndex(it=>it.contains(document.activeElement)):-1
 const toggled=ui.showExample?items.findIndex(it=>it.querySelector(`details[data-example-statements="${CSS.escape(ui.showExample)}"]`)):-1
 const activePage=pages.findIndex(indices=>indices.includes(toggled>=0?toggled:activeItem))
 const p=activePage>=0?activePage:Math.max(0,Math.min(pages.length-1,ui.pages[key]||0));ui.pages[key]=p;const keep=new Set(pages[p]);
 items.forEach((it,i)=>{it.style.display=keep.has(i)?'':'none'});
 // A page whose single row is still taller than the host squeezes (thumbnails shrink) instead of clipping.
 const hb=host.getBoundingClientRect().bottom;if(pages[p].some(i=>items[i].getBoundingClientRect().bottom>hb+1))host.classList.add('is-tight');
 if(pages[p].length===1&&isFull(items[pages[p][0]])){const it=items[pages[p][0]];it.classList.add('page-alone');it.style.height=host.clientHeight+'px'}
 if(ctl&&!ctl.hidden){ctl.querySelector('.pager-count').textContent=`Page ${p+1} of ${pages.length}`;const [pv,nx]=ctl.querySelectorAll('button');pv.disabled=p===0;nx.disabled=p===pages.length-1}}
function turnPage(key,delta){ui.pages=ui.pages||{};ui.pages[key]=Math.max(0,(ui.pages[key]||0)+delta);layoutPagers()}
function levelColor(l){return ['#8A5DC0','#477FCC','#489C94','#7D972C','#C86E29'][Math.min(4,l.order-1)]}
// "Add an activity", "Add a short-term outcome": the composer names what it adds.
function newStatement(id){return `<div class="new-statement"><label><span>${e(singularLevel(id))} <span class="required" aria-label="Required">*</span></span><textarea data-draft="${attr(id)}" data-role="custom" placeholder="${attr(singularLevel(id))} Description">${e(m().drafts?.[id]||'')}</textarea></label><div class="actions">${b('Add '+e(singularLevel(id)),'add:'+id,'add-button primary')}</div><p class="composer-feedback" role="status">${e(ui.addNotice||'')}</p></div>`}
function statementBrowser(d){const level=lvl(d.levelId),query=(d.query||'').trim().toLowerCase(),library=getStatementLibrary();const cards=EXAMPLE_MODELS.filter(ex=>!d.sector||ex.sector===d.sector).map(ex=>{const list=library.filter(s=>level.dataLevelIds.includes(s.levelId)&&ex.rows.some(r=>r.levelId===s.levelId&&r.text===s.text)&&(!query||s.text.toLowerCase().includes(query)||ex.title.toLowerCase().includes(query)));if(!list.length)return '';const built=buildDiagramSvg(exampleModel(ex),{width:1240});return `<article class="library-model-card" data-page-item><h3>${e(ex.title)}</h3><div class="model-thumbnail" aria-label="${attr(ex.title)}: Whole Model">${built.svg}</div><p class="card-description">${e(ex.rows.find(r=>r.levelId==='L1')?.text||ex.title)}</p><details class="card-statements" data-example-statements="${attr(ex.id)}" ${query||d.expanded?.includes(ex.id)?'open':''}><summary>Choose A Statement</summary>${pagerWrap('stm-'+ex.id,list.map(s=>statementChoice(s,d)).join(''),'stm-host')}</details></article>`}).filter(Boolean);const yours=library.filter(s=>s.yours&&level.dataLevelIds.includes(s.levelId)&&(!query||s.text.toLowerCase().includes(query)));const inExample=new Set(EXAMPLE_MODELS.flatMap(ex=>ex.rows.map(r=>r.levelId+'|'+r.text))),more=library.filter(s=>!s.yours&&level.dataLevelIds.includes(s.levelId)&&!inExample.has(s.levelId+'|'+s.text)&&(!d.sector||s.sector===d.sector)&&(!query||s.text.toLowerCase().includes(query)));return dialogFrame('Search Examples',`<label class="library-search"><span class="sr-only">Search Examples</span><input data-statement-search value="${attr(d.query||'')}" placeholder="Search Examples"></label><div class="level-filter-cards" aria-label="Filter By Level">${levels().map(l=>b(e(menuCase(S.levelLabel(l))),'statement-level:'+l.id,l.id===d.levelId?'current':'',`aria-pressed="${l.id===d.levelId}"`)).join('')}</div><label class="sector-filter"><span>Sector</span><select data-statement-sector>${option('','All Sectors',d.sector)}${getSectors().map(s=>option(s.id,menuCase(prettySlug(s.id)),d.sector)).join('')}</select></label>${getUserBank().length?b('Manage Saved Wording','saved-wording','text-button'):''}<div class="pager-wrap"><div class="pager-host statement-results" data-pager="ex" aria-label="Example Models">${cards.join('')}${yours.length?`<article class="library-model-card is-yours" data-page-item data-page-full><h3>My Saved Wording</h3>${pagerWrap('stm-yours',yours.map(s=>statementChoice(s,d)).join(''),'stm-host')}</article>`:''}${more.length?`<article class="library-model-card is-more" data-page-item data-page-full><h3>More Statements</h3>${pagerWrap('stm-more',more.map(s=>statementChoice(s,d)).join(''),'stm-host')}</article>`:''}${!cards.length&&!yours.length&&!more.length?'<p role="status">No examples match your search.</p>':''}</div><div class="pager-ctl" data-pager-ctl="ex" hidden></div></div>`,b('Done','close','primary'),true)}
function statementChoice(s,d){const added=m().rows.some(r=>r.levelId===d.levelId&&(r.statementId===s.id||r.text===s.text));return `<div class="statement-choice" data-page-item><p>${e(s.text)}</p>${b(added?'✓ Added':'Add Statement','statement-add:'+s.id,added?'added-button':'',added?'disabled':'')}</div>`}

function indicatorLibrary(d){const level=d.levelId?lvl(d.levelId):null,query=(d.query||'').trim().toLowerCase(),eligibleLevels=levels().filter(l=>l.allowIndicators&&(!level||l.id===level.id)),list=INDICATORS.filter(i=>eligibleLevels.some(l=>l.dataLevelIds.includes(i.levelId))&&(!d.sector||i.sector===d.sector)&&(!query||i.statement.toLowerCase().includes(query)));return dialogFrame('Indicator Examples',`<div class="library-filters"><label><span>Level</span><select data-browse-indicator-level>${option('','All Levels',d.levelId)}${levels().filter(l=>l.allowIndicators).map(l=>option(l.id,menuCase(S.levelLabel(l)),d.levelId)).join('')}</select></label><label><span>Sector</span><select data-browse-indicator-sector>${option('','All Sectors',d.sector)}${getSectors().map(s=>option(s.id,prettySlug(s.id),d.sector)).join('')}</select></label><label class="library-search"><span>Search Indicators</span><input data-browse-indicator-search value="${attr(d.query||'')}"></label></div><p class="library-count" role="status">${list.length} indicators</p>${pagerWrap('indlib',`${list.map(i=>{const eligible=m().rows.filter(r=>lvl(r.levelId).dataLevelIds.includes(i.levelId)),idLevel=levels().find(l=>l.dataLevelIds.includes(i.levelId));return `<article class="library-statement" data-page-item><p>${e(i.statement)}</p><details><summary>View Indicator Details</summary><p>${e(i.definition||'')}</p><dl><dt>Data Source</dt><dd>${e(i.dataSource||'Not specified')}</dd><dt>Collection Method</dt><dd>${e(i.collectionMethod||'Not specified')}</dd></dl></details>${eligible.length?`<label><span>Add To Statement</span><select data-indicator-target="${attr(i.id)}">${eligible.map(r=>option(r.id,r.text,'')).join('')}</select></label>${b('Use Indicator','library-indicator-add:'+i.id)}`:b('Choose A '+e(S.levelLabel(idLevel).toLowerCase())+' statement','statements:'+idLevel.id,'text-button')}</article>`}).join('')||`<p>No library indicators match these filters.</p>${b('View All Levels','all-indicators','text-button')}`}`,'indicator-library-results')}`,b('Done','close','primary'),true)}
function indicatorReferences(){let ref=0;return levels().flatMap(l=>rows(l.id).flatMap(r=>r.indicators.map((i,index)=>({ref:++ref,r,i,index}))))}
function indicatorTable(){const hasRows=m().rows.some(r=>r.text.trim()),refs=indicatorReferences(),byRow=Object.fromEntries(m().rows.map(r=>[r.id,refs.filter(x=>x.r.id===r.id).map(x=>x.ref)])),built=buildDiagramSvg(m(),{width:1240,blank:!hasRows,cardAction:'measure-statement',levelAction:'measure-level',indicatorRefs:byRow});return `<section class="indicator-table-section b2-table" aria-label="Indicator Table"><div class="b2-table-head"><h2>Indicator Table</h2>${b('Add An Indicator','measure-select','text-button compact')}</div>${refs.length?pagerWrap('measure-table',`<table class="indicator-table"><thead data-pager-fixed><tr><th scope="col"><span class="sr-only">Edit</span></th><th scope="col">Ref.</th><th scope="col">Statement / Indicator</th><th scope="col">Data Source</th><th scope="col">Baseline</th><th scope="col">Target</th><th scope="col">Frequency</th></tr></thead><tbody>${refs.map(({ref,r,i,index})=>`<tr data-page-item><td>${b(ICON.edit,'indicator:'+r.id+':'+index,'icon-button table-edit',`aria-label="Edit Indicator ${ref}"`)}</td><th scope="row"><span class="statement-code" style="--level-color:${levelColor(lvl(r.levelId))}">${e(built.rowCodes[r.id]||'Statement')}</span></th><td><strong>${e(r.text)}</strong><p><span class="indicator-number">${ref}.</span> ${e(i.statement||'Untitled Indicator')}</p></td><td>${e(i.dataSource||'Not Specified')}</td><td>${e(i.baseline||'-')}</td><td>${e(i.target||'-')}</td><td>${e(i.frequency||'-')}</td></tr>`).join('')}</tbody></table>`,'indicator-table-scroll'):'<p>No indicators selected yet. Choose Add An Indicator to begin.</p>'}</section>`}
function measureIndicators(d){const eligible=m().rows.filter(r=>r.text.trim()&&S.allowsIndicators(r.levelId)),r=eligible.find(r=>r.id===d.id),level=lvl(r?.levelId||d.levelId),query=(d.query||'').toLowerCase().trim(),linked=r?suggestionOrderIds(r):new Set(),added=i=>r?.indicators.some(x=>x.sourceId===i.id||x.statement===i.statement),area=m().sector==='other'?'':(m().sector||statementProgramArea(r,level)),rank=i=>added(i)?0:linked.has(i.id)?1:area&&i.sector===area?2:3,list=r?INDICATORS.filter(i=>level.dataLevelIds.includes(i.levelId)&&(!d.sector||i.sector===d.sector)&&(!query||i.statement.toLowerCase().includes(query))).map((i,n)=>[i,n]).sort((a,b)=>rank(a[0])-rank(b[0])||a[1]-b[1]).map(x=>x[0]):[];return dialogFrame(d.fixed?'Indicator Examples':'Add An Indicator',`<div class="measure-picker">${d.fixed&&r?`<p class="associated-statement"><strong>${e(r.text)}</strong></p>`:`<label><span>Select A Statement To Work With</span><select data-measure-row>${option('','Please Select A Statement',r?.id||'')}${eligible.map(x=>option(x.id,x.text,r?.id)).join('')}</select></label>`}${r?`${r.indicators.length?`<div class="picked-indicators"><h3>Selected Indicators</h3>${r.indicators.map((i,n)=>`<div><p>${e(i.statement||'Untitled Indicator')}</p>${b('Edit','indicator:'+r.id+':'+n,'text-button')}</div>`).join('')}</div>`:''}<div class="compact-indicator-filters"><label><span class="sr-only">Search Indicators</span><input data-measure-search value="${attr(d.query||'')}" placeholder="Search Indicators"></label><label><span class="sr-only">Sector</span><select data-measure-sector>${option('','All Sectors',d.sector)}${getSectors().map(x=>option(x.id,menuCase(prettySlug(x.id)),d.sector)).join('')}</select></label></div>${pagerWrap('measure-pick',`${list.map((i,n)=>`<article data-page-item class="${added(i)?'is-added':''} ${n&&added(list[n-1])&&!added(i)?'after-added':''}"><p>${e(i.statement)}</p><details><summary>Details</summary><p>${e(i.definition||'')}</p><dl><dt>Data Source</dt><dd>${e(i.dataSource||'Not Specified')}</dd><dt>Collection Method</dt><dd>${e(i.collectionMethod||'Not Specified')}</dd></dl></details>${b(added(i)?'✓ Added':'Add Indicator','measure-add:'+i.id,added(i)?'added-button':'',added(i)?'disabled':'')}</article>`).join('')||'<p>No matching library indicators. You can write your own.</p>'}`,'compact-indicator-results')}`:`<p>${eligible.length?'Select a statement to find indicators that fit its section.':'Add an Output or Outcome in Build before choosing indicators.'}</p>`}</div>`,(r&&!d.fixed?b('Write My Own Indicator','measure-own:'+r.id,'text-button'):'')+b('Done','close','primary'),true)}

function reviewIssues(){const measurable=m().rows.filter(r=>S.allowsIndicators(r.levelId));return {empty:levels().filter(l=>!rows(l.id).some(r=>r.text.trim())),unlinked:m().rows.filter(r=>r.text.trim()&&S.rowOrder(r)>1&&!r.from.length),unmeasured:measurable.filter(r=>r.priority&&!r.indicators.some(i=>i.statement.trim())),incomplete:measurable.filter(r=>r.indicators.some(i=>!i.statement.trim()||!i.dataSource.trim()||!i.collectionMethod.trim())),missing:m().rows.filter(r=>r.unresolvedFrom?.length)}}
function exportOptions(){return dialogFrame('Export Model',`<div class="export-options">${b('Word Model','export:word','primary')}${b('Excel Tracking Table','export:excel')}${b('Diagram Image','export:png')}${b('Diagram (SVG)','export:svg')}${b('Print Or PDF','export:print')}</div>`)}

function contactForm(d) {
  const bug = d.kind === 'bug-report'
  const title = bug ? 'Bug Report' : 'Feedback'
  if (d.finished) {
    const status = '<div class="contact-sent" role="status"><p><strong>Thank you.</strong></p><p>Your entries stayed on this page.</p></div>'
    return dialogFrame(title, status, b('Done', 'close', 'primary'), 'contact-modal')
  }
  const f = d.form
  const choices = bug ? ['Overview','Build','Glossary','Statements','Export','Other'] : ['General','Suggestion','Question']
  const body = `<div class="contact-form">
    <p>This form stays on this page. Closing it clears your entries.</p>
    <label><span>Name</span><input data-contact="name" autocomplete="name" value="${attr(f.name)}"></label>
    <label><span>Email</span><input type="email" data-contact="email" autocomplete="email" value="${attr(f.email)}"></label>
    <label><span>${bug ? 'Where It Happened' : 'Type'}</span><select data-contact="topic">${choices.map(c => option(c,c,f.topic)).join('')}</select></label>
    <label class="contact-message"><span>${bug ? 'What Happened' : 'Your Feedback'}</span><textarea data-contact="message" ${d.missing ? 'aria-invalid="true" aria-describedby="contact-error"' : ''}>${e(f.message)}</textarea></label>
    ${d.missing ? '<p class="contact-error" id="contact-error" role="alert">Enter a message before finishing.</p>' : ''}
  </div>`
  return dialogFrame(title, body, b('Cancel', 'close', 'text-button') + b('Finish', 'contact-finish', 'primary'), 'contact-modal')
}
function dialogFrame(title,content,footer='',wide=false){return `<div class="modal-shade"><section class="modal ${wide===true?'wide':wide||''}" role="dialog" aria-modal="true" aria-labelledby="dialog-title"><header class="modal-header"><h2 id="dialog-title">${e(title)}</h2>${ui.modal?.kind==='busy'?'':b(ICON.x,'close','icon-button', 'aria-label="Close" data-cancel')}</header><div class="modal-body">${ui.error&&ui.notice?`<div class="notice warning" role="alert">${e(ui.notice)}</div>`:''}${content}</div>${footer?`<footer class="modal-actions actions">${footer}</footer>`:''}</section></div>`}
function modal(){const d=ui.modal;if(!d)return '';if(d.kind==='example')return examplePreview(d)
if(d.kind==='guard')return dialogFrame(d.title,`<p>${e(d.message||'Your current model will be replaced. Save an editable file if you want to keep it.')}</p>${d.action==='Start New'&&getUserBank().length?`<label class="choice"><input type="checkbox" data-clear-personal ${ui.clearPersonal?'checked':''}><span>Also clear my saved wording (${getUserBank().length} items). Otherwise it stays, marked Yours.</span></label>`:''}`,b('Cancel','close','','data-cancel')+b('Save Current Work','save-current')+b(e(d.action),'confirm-guard','primary'))
if(d.kind==='feedback'||d.kind==='bug-report')return contactForm(d)
if(d.kind==='measure-indicators')return measureIndicators(d)
if(d.kind==='statements')return statementBrowser(d)
if(d.kind==='indicator-library')return indicatorLibrary(d)
if(d.kind==='exports')return exportOptions()
if(d.kind==='details')return statementDetails(d)
if(d.kind==='saved-wording')return dialogFrame('My Saved Wording',`<p>These copies are available across models in this browser. Removing a saved copy keeps all statements already added to a model.</p>${getUserBank().map(x=>`<article class="saved-wording"><p>${e(x.text)}</p>${b('Remove Saved Copy','personal-remove:'+x.id,'text-button')}</article>`).join('')||'<p>No reusable wording is saved.</p>'}`,b('Done','close','primary'))
if(d.kind==='delete-row')return dialogFrame('Delete Statement?',`<p>${e(row(d.id)?.text)}</p><p>This also removes its indicators and its connections to other statements.</p>`,b('Cancel','close','','data-cancel')+b('Delete Statement','delete-confirm:'+d.id,'primary'))
if(d.kind==='pick')return pickIndicator(d)
if(d.kind==='indicator')return indicatorEditor(d)
if(d.kind==='remove-indicator')return dialogFrame('Remove Indicator?',`<p>${e(row(d.id)?.indicators[d.index]?.statement||'Untitled Indicator')}</p><p>Its tracking details will also be removed.</p>`,b('Cancel','close','','data-cancel')+b('Remove Indicator','remove-indicator-confirm','primary'))
if(d.kind==='swap')return dialogFrame('Choose How To Use This Indicator',`<p>${e(d.instance.statement||'Write a different indicator')}</p><p>Replacing keeps the old indicator’s baseline, target, frequency, notes and collection answer unless you clear the choice below.</p><label class="choice"><input type="checkbox" data-retain-tracking ${d.retain!==false?'checked':''}><span>Keep tracking details when replacing</span></label>`,b('Cancel','close','','data-cancel')+b('Add As Another Indicator','swap-add')+b('Replace This Indicator','swap-replace','primary'))
if(d.kind==='remove-personal'){const item=getUserBank().find(p=>p.id===d.id);return dialogFrame('Remove Saved Wording?',`<p>${e(item?.text||'')}</p><p>This removes the reusable copy marked Yours. Existing model statements stay.</p>`,b('Cancel','close','','data-cancel')+b('Remove Saved Wording','personal-remove-confirm','primary'))}
if(d.kind==='settings')return settings(d)

if(d.kind==='open')return dialogFrame('Open Saved Work',`<p>Choose an editable model file (.json) to continue working.</p>${b('Choose Editable File','choose-project','primary')}${d.error?`<p class="notice warning" role="alert">${e(d.error)}</p>`:''}`)
if(d.kind==='conflict')return dialogFrame('Another tab changed this model',`<p>Choose which version to keep. Your current work stays here until you decide.</p><p><strong>This version:</strong> ${e(m().title)}, ${m().rows.length} statements.</p><details><summary>Other version: ${e(S.tabConflict?.model.title)}</summary>${S.tabConflict?.model.rows.map(r=>`<p>${e(r.text)}</p>`).join('')}</details>`,b('Save This Version First','save-current')+b('Keep This Version','conflict:keep','','data-cancel')+b('Use Other Version','conflict:load','primary'))
if(d.kind==='busy')return dialogFrame('Creating Your File',`<p role="status">Please wait while the file is created.</p>`)
return ''}
function statementDetails(d){const r=row(d.id);if(!r)return '';const siblings=rows(r.levelId),position=siblings.indexOf(r);const saved=getUserBank().find(x=>x.text.toLowerCase()===r.text.trim().toLowerCase()&&lvl(r.levelId).dataLevelIds.includes(x.levelId));return dialogFrame('Edit '+singularLevel(r.levelId),`<div class="fields">${field(singularLevel(r.levelId)+' *','rowText',d.rowText??r.text,true)}</div><div class="row-actions actions">${b('Move Up','move:'+r.id+':-1','text-button',position===0?'disabled':'')}${b('Move Down','move:'+r.id+':1','text-button',position===siblings.length-1?'disabled':'')}</div><div class="reuse-wording"><p>${saved?'✓ Saved For Reuse':'Keep This Wording For Other Models'}</p><p class="small">Reusable wording stays on this browser and appears in Search Examples under My Saved Wording. It is separate from this model.</p>${saved?b('Remove Saved Copy','personal-remove:'+saved.id,'text-button'):b('Save Wording For Reuse','reuse:'+r.id,'text-button')}</div>${(r.unresolvedFrom||[]).map(id=>`<p class="notice warning">An imported connection needs repair. ${b('Remove Broken Reference','drop-link:'+r.id+':'+id,'text-button')}</p>`).join('')}`,b('Delete This '+e(singularLevel(r.levelId)),'delete-row:'+r.id,'danger-button')+b('Save And Close','close','primary'))}

function pickIndicator(d){const r=row(d.id),existing=new Set(r.indicators.map(i=>i.sourceId)),alternatives=d.replaceIndex!=null?linkedAlternatives(r):null;let list=d.browse?INDICATORS.filter(i=>(!ui.query||i.statement.toLowerCase().includes(ui.query.toLowerCase()))&&(!ui.level||lvl(ui.level).dataLevelIds.includes(i.levelId))&&(!ui.area||i.sector===ui.area)):alternatives||indicatorsForRow(r);list=list.filter(i=>!existing.has(i.id)||d.browse);if(d.browse)return dialogFrame('Browse library indicators',`<p>These are wider library results. Check that a measure fits your program.</p><div class="fields"><label><span>Search Indicators</span><input data-indicator-search value="${attr(ui.query)}"></label><div class="two-fields"><label><span>Level</span><select data-indicator-level>${option('','All Levels',ui.level)}${levels().map(l=>option(l.id,menuCase(S.levelLabel(l)),ui.level)).join('')}</select></label><label><span>Program area</span><select data-indicator-area>${option('','All library areas',ui.area)}${getSectors().map(s=>option(s.id,prettySlug(s.id),ui.area)).join('')}</select></label></div></div>${pagerWrap('browse',list.map(i=>`<div data-page-item>${b(e(i.statement),'indicator-ref:'+i.id,'result-button')}</div>`).join('')||'<p>No matching indicator is available.</p>','browse-results')}`,b('Write My Own','indicator-own','primary'));
const i=list[ui.idea%Math.max(1,list.length)];return dialogFrame('Add An Indicator',`<p>${e(r.text)}</p>${i?`<div class="suggestion"><div class="small">Library indicator · ${ui.idea%list.length+1} of ${list.length}</div><p>${e(i.statement)}</p>${b('Use This Indicator','indicator-ref:'+i.id,'primary')}</div><div class="actions">${b('Next Idea','indicator-next')}${b('Browse All','indicator-browse','text-button')}</div>`:`<p class="notice">${alternatives?'No linked alternative is available.':'No matching indicator is available. Write one for this statement.'}</p>${b('Browse Wider Library','indicator-browse','text-button')}`}`,b('Write My Own','indicator-own',i?'':'primary'))}
function linkedAlternatives(r) {
  const linked = new Set(indicatorsForRow(r).map(i => i.id))
  return alternativesFor(r.statementId, r, 99).filter(i => linked.has(i.id))
}
function collectionPrompt(r, index, inPanel = false) {
  const i = r.indicators[index]
  const name = inPanel ? 'panel-collects' : 'collects'
  const choices = [['yes', 'Yes'], ['not_yet', 'No'], ['not_sure', 'Not Sure']]
  const canAdd = S.allowsIndicators(r.levelId)
  const alternatives = i.needsNewData && canAdd ? linkedAlternatives(r) : []
  const explanation = inPanel ? '' : '<p class="small">Tell us whether your program already collects the data for this indicator.</p>'
  return `<fieldset><legend>Do You Already Collect This Data?</legend>${explanation}<div class="collection-choices">${choices.map(([value, text]) => `<label class="choice"><input type="radio" name="${name}" data-collects="${value}" ${i.collectsToday === value ? 'checked' : ''}><span>${text}</span></label>`).join('')}</div></fieldset>${i.needsNewData ? `<div class="notice"><p><strong>${e(COPY.measurability.flagChip)}</strong></p><p>${canAdd ? (alternatives.length ? 'Another linked measure may be easier to collect.' : 'No linked alternative is available for this indicator.') : e(ACTIVITY_MEASURE_GUIDANCE)}</p>${alternatives.length ? b('See Another Measure','alternatives:'+r.id+':'+index,'text-button') : ''}${canAdd ? b('Write A Different Indicator','indicator-different:'+r.id+':'+index,'text-button') : ''}</div>` : ''}`
}
function indicatorEditor(d){const r=row(d.id),i=r?.indicators[d.index];if(!i)return '';return dialogFrame('Edit Indicator',`<div class="associated-statement"><strong>Statement</strong><p>${e(r.text)}</p></div><div class="fields">${field('Indicator (Relevant To The Statement Above)','statement',i.statement,true)}${field('Definition','definition',i.definition,true)}${field('Data Source','dataSource',i.dataSource)}${field('Collection Method','collectionMethod',i.collectionMethod)}${collectionPrompt(r,d.index)}<details data-tracking ${ui.tracking?'open':''}><summary>Tracking Details</summary><div class="fields"><div class="two-fields">${field('Baseline','baseline',i.baseline)}${field('Target','target',i.target)}</div>${field('Frequency','frequency',i.frequency)}${field('Notes','notes',i.notes,true)}</div></details><div data-origin-note>${i.edited?'<p class="small">Edited from a library indicator. Your current fields will be used in the downloads.</p>':''}</div>${i.original?`<details><summary>Original Library Reference</summary><p>${e(i.original.statement)}</p><dl><dt>Data Source</dt><dd>${e(i.original.dataSource)}</dd><dt>Collection Method</dt><dd>${e(i.original.collectionMethod)}</dd><dt>Origin</dt><dd>${e(i.original.origin)}</dd></dl><p class="small">The original reference is retained separately. Edits apply only to this model.</p></details>`:''}</div>`,b('Delete This Indicator','remove-indicator:'+r.id+':'+d.index,'danger-button')+b('Done','close','primary'))}
function settings(d){const s=d.settings,preset=PRESETS.find(p=>p.id===s.presetId);return dialogFrame('Model Settings',`<div class="fields"><h3>Program Details</h3>${field('Program Title','title',s.title)}<label><span>Program area (optional)</span><select data-setting="sector">${areaOptions(s.sector)}</select></label>${s.sector==='other'?field('Other program area (optional)','otherSector',s.otherSector):''}<p class="small">Program area picks the example and suggested indicators. Changing it keeps your existing statements and indicators.</p><h3>Model Structure</h3><label><span>Number Of Levels</span><select data-setting="preset">${PRESETS.map(p=>option(p.id,p.name,s.presetId)).join('')}</select></label>${s.presetId!==m().presetId?`<div class="notice warning">${preset.levels.length<levels().length?'The two intermediate outcome levels will appear together. Their original placement, indicators and connections will be retained.':'Outcome levels will separate again, retaining their original statements and connections.'} Review the level names before applying.</div>`:''}<details><summary>Custom Level Names</summary><div class="fields">${preset.levels.map(l=>field(l.label,'level:'+l.id,s.labelOverrides[l.id]||l.label)).join('')}</div></details><details><summary>Advanced</summary><h3>Library</h3><p>${e(LIBRARY.name||'Built-in library')}${LIBRARY.date?' · '+e(LIBRARY.date):''}</p><div class="actions">${b('Load Library File','library-load')}${b('Use Built-In Library','library-builtin')}${LIBRARY.folderAvailable?b('Use File Next To This Page','library-folder'):''}${b('Export Active Library','library-export')}</div><h3>My Saved Wording</h3>${getUserBank().map(p=>`<div class="saved-wording"><p><strong>Yours:</strong> ${e(p.text)}</p><div class="actions">${b('Reuse','personal-use:'+p.id,'text-button')}${b('Remove','personal-remove:'+p.id,'text-button')}</div></div>`).join('')||'<p>No wording saved yet. Use Statement details to keep wording for reuse.</p>'}</details></div>`,b('Cancel','close','','data-cancel')+b('Apply Settings','settings-apply','primary'))}


// Drag from a card to a card in the next section to add a connection.
let drag=null,dragJustEnded=false
function onDragStart(event){if(event.button!==0||ui.modal)return;const card=event.target.closest('.b2-canvas g[data-row-id][data-act]');if(!card||!row(card.dataset.rowId))return;drag={id:card.dataset.rowId,x:event.clientX,y:event.clientY,live:false,line:null};window.addEventListener('pointermove',onDragMove);window.addEventListener('pointerup',onDragEnd,{once:true})}
function dragPoint(svg,event){const ctm=svg.getScreenCTM();if(!ctm)return {x:0,y:0};const pt=new DOMPoint(event.clientX,event.clientY).matrixTransform(ctm.inverse());return {x:pt.x,y:pt.y}}
function onDragMove(event){if(!drag)return;if(!drag.live){if(Math.hypot(event.clientX-drag.x,event.clientY-drag.y)<6)return;drag.live=true;ui.dragSource=drag.id;fitAll();const svg=root.querySelector('[data-b2-diagram] svg'),card=svg?.querySelector(`g[data-row-id="${CSS.escape(drag.id)}"] rect:not([stroke-dasharray])`);if(svg&&card){const box=card.getBBox(),line=document.createElementNS('http://www.w3.org/2000/svg','line');line.setAttribute('data-drag-line','');line.setAttribute('x1',box.x+box.width);line.setAttribute('y1',box.y+box.height/2);line.setAttribute('stroke','#B66C00');line.setAttribute('stroke-width','3');line.setAttribute('stroke-dasharray','6 4');line.setAttribute('pointer-events','none');svg.appendChild(line);drag.line=line}}
 event.preventDefault();if(drag.line){const pt=dragPoint(drag.line.ownerSVGElement,event);drag.line.setAttribute('x2',pt.x);drag.line.setAttribute('y2',pt.y)}}
function onDragEnd(event){window.removeEventListener('pointermove',onDragMove);const d=drag;drag=null;if(!d?.live)return;dragJustEnded=true;setTimeout(()=>{dragJustEnded=false},0);ui.dragSource=null;d.line?.remove();
 const hit=document.elementFromPoint(event.clientX,event.clientY)?.closest('.b2-canvas g[data-row-id]'),source=row(d.id),target=hit&&row(hit.dataset.rowId);
 if(source&&target&&canConnect(source,target)&&!target.from.includes(source.id)){S.toggleRowLink(target.id,source.id);announce('Connection Added')}else updateLiveModel()}
async function runAction(value){try{await action(value)}catch(err){ui.modal=null;tell(err.message||'That action could not be completed. Save an editable file and try again.',true)}}
function onClick(event){const button=event.target.closest('[data-act]');if(!button||button.disabled)return;return runAction(button.dataset.act)}
async function action(value){const cut=value.indexOf(':'); const act=cut<0?value:value.slice(0,cut); let id=cut<0?'':value.slice(cut+1), n='';
if(['indicator','remove-indicator','move','alternatives','indicator-different','ind-priority','b2-check-data'].includes(act)){const split=id.lastIndexOf(':');n=id.slice(split+1);id=id.slice(0,split)}
else if(act==='drop-link'){const target=m().rows.slice().sort((a,b)=>b.id.length-a.id.length).find(r=>id.startsWith(r.id+':'));if(target){n=id.slice(target.id.length+1);id=target.id}}
const index=Number(n),d=ui.modal;
// The next-step hint has its own acts so only lane headers carry b2-lane and only cards carry b2-edit.
if(act==='b2-go-lane')return action('b2-lane:'+id)
if(act==='b2-go-edit')return action('b2-edit:'+id)
if(act==='page'){const q=id.lastIndexOf(':');turnPage(id.slice(0,q),Number(id.slice(q+1)));return}
if(act==='dismiss'){ui.notice='';renderShell(root);return}
if(act==='home'){navigate('home');return}
if(act==='glossary'){navigate('home');ui.glossary=true;renderShell(root);focusMain();return}
if(act==='results-library'){
  checkpoint()
  ui.nav=false;ui.notice='';ui.glossary=false
  ui.results={kind:'all',levelId:'',sector:'',query:'',selected:'',indicator:'',options:false}
  if(ui.pages)ui.pages['library-results']=0
  renderShell(root)
  focusMain()
  return
}
if(act==='library-options'){ui.results.options=!ui.results.options;renderShell(root);return}
if(act==='library-level'){ui.results.levelId=id;if(ui.pages)ui.pages['library-results']=0;renderShell(root);return}
if(act==='library-result'){
  ui.results.selected=id
  if(ui.pages)ui.pages['library-detail']=0
  renderShell(root)
  root.querySelector('.library-result-detail h2')?.focus({preventScroll:true})
  return
}
if(act==='library-indicator-result'){
  ui.results.indicator=id
  if(ui.pages)ui.pages['library-detail']=0
  renderShell(root)
  root.querySelector('.library-result-detail h2')?.focus({preventScroll:true})
  return
}
if(act==='library-back'){
  // A result opened from an indicator goes back to that indicator first.
  const fromResult=!!ui.results.selected
  const id=fromResult?ui.results.selected:ui.results.indicator
  if(fromResult)ui.results.selected='';else ui.results.indicator=''
  if(ui.pages)ui.pages['library-detail']=0
  renderShell(root)
  const key=fromResult?'data-library-result':'data-library-indicator-result'
  ;(root.querySelector(`[${key}="${CSS.escape(id)}"]`)||root.querySelector('.library-result-detail h2'))?.focus({preventScroll:true})
  return
}
if(act==='library-add'){
  const source=currentLibrary().statements.find(s=>s.id===id), level=source&&resultLevel(source)
  if(level&&!resultAlreadyAdded(source,level)){
    S.addRow(level.id,{text:source.text,statementId:source.id,origLevelId:source.levelId})
    root.querySelector('[data-act="library-back"]')?.focus({preventScroll:true})
    announce('Statement added to '+S.levelLabel(level)+'.')
  }
  return
}
if(act==='start'){if(!m())S.startWorkspace();navigate('build',{mode:'one',levelId:levels()[0].id});return}
if(act==='continue'){navigate(['build','measure','review'].includes(ws().view)?ws().view:'build');return}
if(act==='nav'){ui.nav=!ui.nav;renderShell(root);return}
if(act==='file'){checkpoint();ui.file=!ui.file;renderShell(root);return}
if(act==='view'){navigate(id);return}
if(act==='mode'){checkpoint();S.setWorkspace({mode:id});return}
if(act==='level'||act==='review-level'){navigate('build',{levelId:id,mode:'one'});return}
if(act==='b2-full'){ui.b2Full=!ui.b2Full;renderShell(root);root.querySelector('[data-act="b2-full"]')?.focus({preventScroll:true});return}
if(act==='ind-priority'){S.toggleIndicatorPriority(id,index);root.querySelector(`[data-act="ind-priority:${CSS.escape(id)}:${index}"]`)?.focus({preventScroll:true});return}
if (act === 'b2-priority') {
  S.togglePriority(id)
  root.querySelector(`[data-act="b2-priority:${CSS.escape(id)}"]`)?.focus({preventScroll:true})
  return
}
if (act === 'b2-check-data') {
  ui.b2Data = row(id)?.indicators[index]?.id
  renderShell(root)
  root.querySelector('.b2-feasibility h1')?.focus({preventScroll:true})
  return
}
if (act === 'b2-back-indicators') {
  const selection = b2DataSelection()
  ui.b2Data = null
  renderShell(root)
  if (selection) root.querySelector(`[data-act="b2-check-data:${CSS.escape(selection.r.id)}:${selection.index}"]`)?.focus({preventScroll:true})
  return
}
if(act==='b2-pane'){checkpoint();ui.selectedEdge=null;ui.connectSource=null;if(id==='table')ui.connections=false;S.setWorkspace({buildPane:id==='table'?'table':'canvas'});root.querySelector(`[data-act="b2-pane:${id}"]`)?.focus({preventScroll:true});return}
if(act==='edge-select'){ui.selectedEdge=ui.selectedEdge===id?null:id;updateLiveModel();if(ui.selectedEdge){root.querySelector(`[data-edge-hit="${CSS.escape(id)}"]`)?.focus({preventScroll:true});announce('Connection Selected')}return}
if(act==='b2level'||act==='b2-add'||act==='b2-lane'){ui.b2Full=false;ui.selectedEdge=null;checkpoint();ui.connections=false;ui.b2Edit=null;ui.connectSource=null;ui.addNotice='';S.setWorkspace({levelId:id});if(act==='b2-add')root.querySelector('[data-draft]')?.focus();return}
if(act==='b2-own'){const input=root.querySelector(`[data-b2-own="${CSS.escape(id)}"]`),text=(input?.value||'').trim();if(!row(id))return;if(!text){announce('Write an indicator first.');input?.focus();return}const idx=S.attachIndicatorInstance(id,S.blankIndicatorInstance());if(idx<0)return;S.setIndicatorField(id,idx,'statement',text);S.save();renderShell(root);root.querySelector(`[data-b2-own="${CSS.escape(id)}"]`)?.focus({preventScroll:true});announce('Indicator Added');return}
if(act==='b2-examples'){const r=row(id);if(r&&S.allowsIndicators(r.levelId))open('measure-indicators',{id,levelId:r.levelId,query:'',sector:'',fixed:true});return}
if(act==='b2connections'){checkpoint();S.setWorkspace({buildPane:'canvas'},true);ui.connections=true;ui.connectSource=null;ui.b2Edit=null;renderShell(root);return}
if(act==='b2-edit'){const r=row(id);if(!r)return;ui.b2Full=false;ui.selectedEdge=null;ui.connections=false;ui.b2Data=null;ui.b2Edit=id;S.setWorkspace({levelId:r.levelId},true);renderShell(root);const t=root.querySelector('[data-rowtext]');if(t)t.focus({preventScroll:true});return}
if(act==='connections'){checkpoint();ui.connections=true;ui.connectSource=null;renderShell(root);focusMain();return}
if(act==='measure-select'){open('measure-indicators',{id:'',levelId:activeLevel(),query:'',sector:''});return}
if(act==='saved-wording'){open('saved-wording');return}
if(act==='add'){const added=S.commitDrafts(id);ui.addNotice=added.length?singularLevel(id)+' Added. Select Its Card To Edit.':'Write A Statement Before Adding.';S.save();root.querySelector(`[data-draft="${CSS.escape(id)}"]`)?.focus();announce(added.length?'Statement added.':'Write a statement before adding.');return}
if(act==='connect-cancel'){ui.connectSource=null;ui.connectNotice='';updateLiveModel();return}
if(act==='connect-in-model'){navigate('build',{buildPane:'canvas'});ui.connections=true;ui.connectSource=id;ui.connectNotice='';renderShell(root);root.querySelector(`[data-row-id="${CSS.escape(id)}"]`)?.focus();return}
if(act==='connect-box'){const target=row(id),source=row(ui.connectSource);if(!target)return;if(!source){ui.connectSource=id;ui.connectNotice='';updateLiveModel();root.querySelector(`[data-row-id="${CSS.escape(id)}"]`)?.focus();return}if(source.id===id){ui.connectSource=null;ui.connectNotice='';updateLiveModel();return}if(!canConnect(source,target)){ui.connectNotice='Choose a card in the next section, or cancel to choose a different starting card.';updateLiveModel();return}const removing=target.from.includes(source.id);ui.connectNotice=removing?'Connection Removed':'Connection Added';ui.connectSource=null;S.toggleRowLink(target.id,source.id);root.querySelector(`[data-row-id="${CSS.escape(id)}"]`)?.focus();announce(ui.connectNotice);return}
if(act==='statement-level'){d.levelId=id;renderShell(root);return}
if(act==='measure-fit'){ui.measureFit=!ui.measureFit;renderShell(root);return}
if(act==='measure-statement'||act==='measure-level'){const target=row(id);open('measure-indicators',{id:target?.id||'',levelId:target?.levelId||(act==='measure-level'?id:activeLevel()),query:'',sector:''});return}
if(act==='measure-add'){const target=row(d.id)||rows(d.levelId).find(r=>r.text.trim()),ref=INDICATORS.find(i=>i.id===id);if(target&&ref&&S.allowsIndicators(target.levelId)&&lvl(target.levelId).dataLevelIds.includes(ref.levelId)&&!target.indicators.some(i=>i.sourceId===id||i.statement===ref.statement)){d.id=target.id;const scroll=root.querySelector('.modal-body')?.scrollTop||0;S.attachIndicatorInstance(target.id,S.instanceFromRef(id));root.querySelector('.modal-body')?.scrollTo(0,scroll);announce('Indicator Added')}return}
if(act==='measure-own'){if(row(id))openNewIndicator(id,{returnDialog:{...d}});return}
if(act==='example-zoom'){ui.exampleFit=!ui.exampleFit;renderShell(root);return}
if(act==='live-fit'){ui.liveFit=!ui.liveFit;renderShell(root);return}
if(act==='examples'){ui.exampleFit=false;if(EXAMPLE_MODELS.length)open('example',{id:EXAMPLE_MODELS[0].id});else tell('No examples are available in the active library.');return}
if(act==='example'){ui.modal.id=id;renderShell(root);return}
if(act==='back-examples'){close();return}
if(act==='use-example'){const example=EXAMPLE_MODELS.find(x=>x.id===id);replaceGuard(()=>{ui.modal=null;S.startFromTemplate(example, undefined, true);ui.b2Edit=null;ui.connections=false;ui.connectSource=null;ui.selectedEdge=null;ui.b2Full=false;S.setWorkspace({view:'build',buildPane:'canvas',mode:'one',levelId:levels()[0].id},true);S.setView('build')},'Use '+example.title+'?','Use This Example');return}
if(act==='exports'){open('exports');return}
if(act==='statements'){open('statements',{levelId:id||activeLevel(),sector:m().sector==='other'?'':m().sector,query:''});return}
if(act==='statement-add'){const source=getStatementLibrary().find(s=>s.id===id);if(source&&!m().rows.some(r=>r.levelId===d.levelId&&(r.statementId===id||r.text===source.text))){const level=lvl(d.levelId);if(level.dataLevelIds.includes(source.levelId)){const scroll=root.querySelector('.modal-body')?.scrollTop||0;S.addRow(level.id,{text:source.text,statementId:source.yours?null:source.id});root.querySelector('.modal-body')?.scrollTo(0,scroll);announce('Statement added to '+S.levelLabel(level)+'.')}}return}
if(act==='all-indicators'){d.levelId='';d.query='';d.sector='';renderShell(root);return}
if(act==='browse-indicators'){open('indicator-library',{levelId:id||'',sector:m().sector==='other'?'':m().sector,query:''});return}
if(act==='library-indicator-add'){const target=root.querySelector(`[data-indicator-target="${CSS.escape(id)}"]`)?.value,r=row(target),ref=INDICATORS.find(i=>i.id===id);if(r&&ref&&S.allowsIndicators(r.levelId)&&lvl(r.levelId).dataLevelIds.includes(ref.levelId)){ui.modal=null;const index=S.attachIndicatorInstance(r.id,S.instanceFromRef(id));open('indicator',{id:r.id,index})}return}
if(act==='new'){ui.file=false;chooseNew();return}
if(act==='confirm-guard'){const fn=d.fn;ui.modal=null;fn();return}
if(act==='save-current'){S.exportProject();announce('Editable file created. Choose the replacement action explicitly when you are ready.');return}
if(act==='feedback'||act==='bug-report'){open(act,{form:{name:'',email:'',topic:act==='bug-report'?({home:'Overview',build:'Build',glossary:'Glossary'}[view()]||'Other'):'General',message:''}});return}
if(act==='contact-finish'){if(!d?.form)return;if(!d.form.message.trim()){d.missing=true;renderShell(root);root.querySelector('[data-contact="message"]')?.focus();return}d.finished=true;d.missing=false;renderShell(root);focusDialog();return}
if(act==='close'){if(d?.kind==='busy')return;if(d?.kind==='conflict')ui.dismissedConflict=S.tabConflict.raw;close();return}
if(act==='details'){open('details',{id});return}
if(act==='delete-row'){open('delete-row',{id,returnDialog:d});return}
if(act==='delete-confirm'){ui.modal=null;S.deleteRow(id);focusMain();return}
if(act==='move'){S.moveRow(id,index);return}
if(act==='drop-link'){S.resolveMissingLink(id,n);return}
if(act==='reuse'){if(d?.kind==='details'&&!(d.rowText??row(id)?.text??'').trim()){tell('Enter a statement before saving wording for reuse.',true);return}const r=row(id);const saved=saveToUserBank({text:r.text,levelId:r.origLevelId||lvl(r.levelId).dataLevelIds[0],sector:m().sector==='other'?'':m().sector});renderShell(root);announce(saved?'Wording Saved For Reuse In This Browser.':'This Wording Is Already Saved.');return}
if(act==='measure-all'){S.setWorkspace({showAllMeasures:!ws().showAllMeasures});return}
if(act==='priorities'){navigate('measure',{measureStage:'priorities'});return}
if(act==='measure-row'){S.setWorkspace({measureRowId:id});return}
if(act==='pick'||act==='alternatives'){const r=row(id);if(!S.allowsIndicators(r?.levelId))return;ui.idea=0;ui.query='';ui.level=r.levelId;ui.area=m().sector==='other'?'':m().sector;open('pick',{id,browse:false,replaceIndex:act==='alternatives'?index:null});return}
if(act==='indicator-next'){ui.idea++;renderShell(root);return}
if(act==='indicator-browse'){ui.modal.browse=true;ui.query='';ui.level='';ui.area='';renderShell(root);return}
if(act==='indicator-own'||act==='indicator-ref'){if(!S.allowsIndicators(row(d?.id)?.levelId))return;const instance=act==='indicator-own'?S.blankIndicatorInstance():S.instanceFromRef(id);if(d.replaceIndex!=null){open('swap',{id:d.id,index:d.replaceIndex,instance,retain:true});return}const rid=d.id;ui.tracking=false;if(act==='indicator-own'){openNewIndicator(rid);return}ui.modal=null;const idx=S.attachIndicatorInstance(rid,instance);open('indicator',{id:rid,index:idx});return}
if(act==='indicator-different'){if(!S.allowsIndicators(row(id)?.levelId))return;open('swap',{id,index,instance:S.blankIndicatorInstance(),retain:true});return}
if(act==='swap-add'||act==='swap-replace'){const rid=d.id;if(act==='swap-add'&&!S.allowsIndicators(row(rid)?.levelId))return;if(act==='swap-add'&&!d.instance.sourceId&&!d.instance.statement?.trim()){openNewIndicator(rid);return}ui.modal=null;let idx=d.index;if(act==='swap-add')idx=S.attachIndicatorInstance(rid,d.instance);else S.replaceIndicator(rid,idx,d.instance,d.retain!==false);ui.tracking=false;open('indicator',{id:rid,index:idx});return}
if(act==='indicator'){ui.tracking=false;S.setWorkspace({measureRowId:id},true);open('indicator',{id,index,...(d?.kind==='measure-indicators'?{returnDialog:{...d}}:{})});return}
if(act==='remove-indicator'){open('remove-indicator',{id,index,returnDialog:d});return}
if(act==='remove-indicator-confirm'){ui.modal=d.returnDialog?.returnDialog||null;S.removeIndicator(d.id,d.index);return}
if(act==='preview'){S.setWorkspace({preview:id});return}
if(act==='zoom'){ui.zoom=id==='fit'?1:Math.max(.25,Math.min(3,ui.zoom*(id==='in'?1.25:.8)));renderShell(root);return}
if(act==='edit-row'){const r=row(id);if(!r)return;navigate('build',{levelId:r.levelId});ui.b2Edit=id;renderShell(root);root.querySelector(`[data-rowtext="${CSS.escape(id)}"]`)?.focus();return}
if(act==='repair-links'){navigate('build',{buildPane:'canvas'});ui.connections=true;renderShell(root);focusMain();return}
if(act==='repair-missing'){const r=reviewIssues().missing[0]||m().rows.find(r=>S.rowOrder(r)>1);if(r){navigate('build',{levelId:r.levelId});open('details',{id:r.id})}else navigate('build');return}
if(act==='incomplete'){const r=reviewIssues().incomplete[0];if(r)open('indicator',{id:r.id,index:r.indicators.findIndex(i=>!i.statement.trim()||!i.dataSource.trim()||!i.collectionMethod.trim())});return}
if(act==='settings'){open('settings',{settings:JSON.parse(JSON.stringify({title:m().title,sector:m().sector,otherSector:m().otherSector||'',presetId:m().presetId,labelOverrides:m().labelOverrides||{}}))});return}
if(act==='settings-apply'){const settings=d.settings;ui.modal=null;S.applyModelSettings(settings);if(!levels().some(l=>l.id===ws().levelId))S.setWorkspace({levelId:levels()[0].id});return}
if(act==='library-load'){root.querySelector('[data-library-file]').click();return}
if(act==='library-builtin'||act==='library-folder'){act==='library-builtin'?useBuiltInLibrary():useFolderLibrary();ui.notice='';ui.error=false;renderShell(root);announce('Library changed. Existing model wording is unchanged.');return}
if(act==='library-export'){downloadBytes(new TextEncoder().encode(JSON.stringify(currentLibrary(),null,2)),'logic-model-library.json','application/json');return}
if(act==='personal-use'){const p=getUserBank().find(p=>p.id===id),level=levels().find(l=>l.dataLevelIds.includes(p.levelId));S.addRow(level.id,{text:p.text});announce('A separate row was added from Yours.');return}
if(act==='personal-remove'){open('remove-personal',{id,returnDialog:ui.modal});return}
if(act==='personal-remove-confirm'){removeFromUserBank(d.id);ui.modal=d.returnDialog;renderShell(root);return}
if(act==='open'){open('open');return}
if(act==='choose-project'){root.querySelector('[data-project-file]').click();return}
if(act==='recover-saved'){const saved=S.getSavedRecovery();if(saved)downloadBytes(new TextEncoder().encode(saved.raw),'previous-autosave.json','application/json');return}
if(act==='replace-saved'){open('guard',{title:'Replace Previous Autosave?',message:'The previous autosave could not be opened. Download it first if you want to keep it. Your current model will become the autosaved version.',action:'Use Current Model',fn:()=>{ui.modal=null;S.replaceUnreadableSaved();renderShell(root)}});return}
if(act==='save'){checkpoint();ui.file=false;S.exportProject();renderShell(root);announce('Editable file created.');return}
if(act==='review-conflict'){ui.dismissedConflict=null;open('conflict');return}
if(act==='conflict'){ui.dismissedConflict=null;ui.modal=null;S.resolveTabConflict(id==='load');return}
if(act==='export'){checkpoint();if(id==='print'){exportDocument();return}ui.modal={kind:'busy'};renderShell(root);try{await ({word:exportDocx,excel:exportXlsx,png:exportPng,svg:exportSvg})[id]();ui.modal=null;tell('File created. Check your downloads.')}catch(err){ui.modal=null;tell('The file could not be created: '+err.message+'. Save an editable file and try again.',true)}return}
}
function onInput(event){const el=event.target,d=ui.modal;try{
if(el.dataset.contact&&d?.form){d.form[el.dataset.contact]=el.value;return}
if(el.hasAttribute('data-title')){S.setTitle(el.value);root.querySelectorAll('[data-model-title]').forEach(h=>h.textContent=el.value)}

if(el.dataset.draft){S.setDraft(el.dataset.draft,el.value);sizeStatement(el);updateLiveModel()}

if(el.dataset.rowtext){S.setRowText(el.dataset.rowtext,el.value.trim()?el.value:el.defaultValue);sizeStatement(el);updateLiveModel()}
if(el.dataset.field){const key=el.dataset.field;if(d?.kind==='indicator'){S.setIndicatorField(d.id,d.index,key,el.value);const target=root.querySelector('[data-origin-note]');if(target)target.innerHTML=row(d.id).indicators[d.index].edited?'<p class="small">Edited from a library indicator. Your current fields will be used in the downloads.</p>':''}else if(d?.kind==='details'){if(key==='rowText'){d.rowText=el.value;if(el.value.trim())S.setRowText(d.id,el.value)}}else if(d?.kind==='settings'){if(key.startsWith('level:'))d.settings.labelOverrides[key.slice(6)]=el.value;else d.settings[key]=el.value}}
if(el.hasAttribute('data-library-search')){
  const start=el.selectionStart, end=el.selectionEnd
  ui.results.query=el.value
  if(ui.pages)ui.pages['library-results']=0
  renderShell(root)
  root.querySelector('[data-library-search]')?.setSelectionRange(start,end)
}
if(el.hasAttribute('data-statement-search')||el.hasAttribute('data-browse-indicator-search')||el.hasAttribute('data-measure-search')){const key=el.hasAttribute('data-statement-search')?'data-statement-search':el.hasAttribute('data-measure-search')?'data-measure-search':'data-browse-indicator-search',pos=el.selectionStart;d.query=el.value;renderShell(root);const input=root.querySelector('['+key+']');input?.focus({preventScroll:true});input?.setSelectionRange(pos,pos)}
if(el.matches('[data-indicator-search]')){const key='data-indicator-search',pos=el.selectionStart;ui.query=el.value;renderShell(root);const input=root.querySelector('['+key+']');input?.focus({preventScroll:true});input?.setSelectionRange(pos,pos)}
if(el.value?.length>32000&&!ui.longTextWarning){ui.longTextWarning=true;ui.notice='Very long text will be shortened in Excel, with a note. Word and the editable file keep the full text.';ui.error=false;const main=root.querySelector('main');main?.insertAdjacentHTML('afterbegin',`<div class="notice warning" role="alert">${e(ui.notice)}</div>`)}
}catch(err){tell(err.message,true)}}
// An erased statement keeps its saved wording until the delete is confirmed,
// so no hidden row or dangling connection can be left behind.
async function onChange(event){const el=event.target,d=ui.modal;if(el.dataset.rowtext&&!el.value.trim()){open('delete-row',{id:el.dataset.rowtext});return}try{
if(el.dataset.contact&&d?.form){d.form[el.dataset.contact]=el.value;return}
if(el.hasAttribute('data-measure-row')){d.id=el.value;d.levelId=row(el.value)?.levelId||activeLevel();d.query='';d.sector='';renderShell(root);return}
if(el.hasAttribute('data-library-kind')){ui.results.kind=el.value;if(ui.pages)ui.pages['library-results']=0;renderShell(root);return}
if(el.hasAttribute('data-library-sector')){ui.results.sector=el.value;if(ui.pages)ui.pages['library-results']=0;renderShell(root);return}
if(el.hasAttribute('data-measure-sector')){d.sector=el.value;renderShell(root);return}
if(el.hasAttribute('data-statement-level')||el.hasAttribute('data-browse-indicator-level')){d.levelId=el.value;renderShell(root);return}
if(el.hasAttribute('data-statement-sector')||el.hasAttribute('data-browse-indicator-sector')){d.sector=el.value;renderShell(root);return}
if(el.dataset.priority){S.togglePriority(el.dataset.priority,true);renderShell(root)}
if(el.dataset.connection){S.toggleRowLink(el.dataset.target,el.dataset.connection)}
if (el.dataset.collects) {
  const inPanel = el.name === 'panel-collects', answer = el.dataset.collects
  const selection = inPanel ? b2DataSelection() : null
  const rowId = inPanel ? selection?.r.id : d?.id
  const index = inPanel ? selection?.index : d?.index
  if (!rowId || index == null) return
  S.answerCollectsToday(rowId, index, answer, true)
  renderShell(root)
  const container = root.querySelector(inPanel ? '.b2-feasibility' : '[role=dialog]')
  container?.querySelector(`[data-collects="${CSS.escape(answer)}"]`)?.focus({preventScroll:true})
}
if(el.matches('[data-indicator-level]')){ui.level=el.value;renderShell(root)}
if(el.matches('[data-indicator-area]')){ui.area=el.value;renderShell(root)}
if(el.hasAttribute('data-clear-personal'))ui.clearPersonal=el.checked
if(el.hasAttribute('data-retain-tracking'))d.retain=el.checked
if(el.dataset.setting){if(el.dataset.setting==='sector'){d.settings.sector=el.value}else{const old=PRESETS.find(p=>p.id===d.settings.presetId),next=PRESETS.find(p=>p.id===el.value),names={...(m().presetLabelOverrides?.[next.id]||{})};for(const l of next.levels){const match=old.levels.find(x=>x.dataLevelIds.join()===l.dataLevelIds.join());if(match&&d.settings.labelOverrides[match.id])names[l.id]=d.settings.labelOverrides[match.id]}d.settings.presetId=next.id;d.settings.labelOverrides=names}renderShell(root)}
if(el.hasAttribute('data-project-file')){const file=el.files[0];if(!file)return;try{const model=S.parseProjectText(await file.text());replaceGuard(()=>{ui.modal=null;ui.results=null;S.replaceProject(model);S.setWorkspace({view:'build',mode:'one',levelId:model.workspace?.levelId||levels()[0].id},true);S.setView('build')},'Open '+model.title+'?','Open this file')}catch(err){open('open',{error:err.message})}}
if(el.hasAttribute('data-library-file')){const file=el.files[0];if(!file)return;try{await chooseLibraryFile(file);ui.notice='';ui.error=false;renderShell(root);announce('Library loaded. Existing model wording is unchanged.')}catch(err){ui.notice=err.message;ui.error=true;renderShell(root)}}
}catch(err){tell(err.message,true)}}
function onToggle(event){if(event.target.dataset.exampleStatements&&ui.modal?.kind==='statements'){const id=event.target.dataset.exampleStatements;if(!ui.modal.query&&!!ui.modal.expanded?.includes(id)!==event.target.open)ui.showExample=id;ui.modal.expanded=(ui.modal.expanded||[]).filter(x=>x!==id);if(event.target.open)ui.modal.expanded.push(id)}if(event.target.hasAttribute?.('data-tracking'))ui.tracking=event.target.open;if(event.target.dataset.exampleStatements)requestAnimationFrame(()=>{layoutPagers();ui.showExample=null})}
function onKey(event){if(ui.selectedEdge&&!ui.modal&&(event.key==='x'||event.key==='X'||event.key==='Delete')&&!event.target.closest?.('input,textarea,select,[contenteditable]')&&onBuild()){event.preventDefault();const [src,tgt]=splitEdge(ui.selectedEdge);ui.selectedEdge=null;const target=row(tgt);if(target?.from.includes(src)){S.toggleRowLink(tgt,src);announce('Connection Removed')}else updateLiveModel();root.querySelector('[data-b2-canvas]')?.focus({preventScroll:true});return}if((event.key==='Enter'||event.key===' ')&&event.target.matches('g[data-act]')){event.preventDefault();runAction(event.target.dataset.act);return}if(event.key==='Escape'){if(ui.modal){event.preventDefault();if(ui.modal.kind!=='busy'){if(ui.modal.kind==='conflict')ui.dismissedConflict=S.tabConflict.raw;if(ui.modal.kind==='details'&&!String(ui.modal.rowText??'').trim()){const r=row(ui.modal.id);delete ui.modal.rowText;if(r&&!r.text.trim()&&!r.indicators.length&&!m().rows.some(x=>x.from.includes(r.id)))S.deleteRow(r.id)}close()}}else if(ui.connectSource){ui.connectSource=null;ui.connectNotice='';updateLiveModel()}else if(ui.selectedEdge&&onBuild()){ui.selectedEdge=null;updateLiveModel()}else if(ui.b2Full&&view()==='build'){ui.b2Full=false;renderShell(root);root.querySelector('[data-act="b2-full"]')?.focus({preventScroll:true})}else if(b2DataSelection()&&view()==='build'){runAction('b2-back-indicators')}else if(ui.b2Edit&&row(ui.b2Edit)&&view()==='build'){event.preventDefault();runAction('b2-add:'+row(ui.b2Edit).levelId)}else if(ui.file||ui.nav){ui.file=false;ui.nav=false;renderShell(root)}return}if(event.key==='Enter'&&event.target.dataset.b2Own){event.preventDefault();runAction('b2-own:'+event.target.dataset.b2Own);return}if(event.key==='Enter'&&(event.ctrlKey||event.metaKey)&&event.target.dataset.draft){event.preventDefault();runAction('add:'+event.target.dataset.draft)}if(event.key==='Tab'&&ui.modal){const list=[...root.querySelectorAll('[role=dialog] button,[role=dialog] input,[role=dialog] select,[role=dialog] textarea,[role=dialog] summary')].filter(el=>!el.disabled&&el.getClientRects().length),first=list[0],last=list.at(-1);if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus()}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus()}}}
