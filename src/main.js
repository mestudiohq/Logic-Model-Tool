import './style.css'
import { subscribe } from './store.js'
import { renderShell } from './ui/shell.js'
import { initLibrary } from './library-source.js'

const app = document.querySelector('#app')
// Settle which library is in use (built-in, the file beside the page, or one the
// person chose) before the first screen draws.
initLibrary().then(() => {
  subscribe(() => renderShell(app))
  renderShell(app)
})
