// Which statement and indicator library the tool uses.
//
// The page always carries its own built-in library, so it works as a single file.
// Two things can replace it:
//   1. logic-model-library.js beside the page or in Library file (optional).
//      The wrapper lets the tool load library data from a desktop file path.
//   2. A library file the person chooses (.json or .js). The browser remembers it
//      until they switch back.
// A chosen file wins over the folder file, which wins over the built-in library.
// A missing folder file is normal. A loaded wrapper with invalid library data,
// or an invalid chosen file, is reported before fallback.
import { LIBRARY, useLibrary, validateLibrary, builtInLibrary, BUILT_IN_DATE } from './data.js'

export const FOLDER_FILE = 'logic-model-library.js'
const CHOSEN_KEY = 'lmb.library.v1'
const BUILTIN_KEY = 'lmb.library.useBuiltIn'

let folderLib = null, folderName = FOLDER_FILE

function read(key) {
  try {
    return localStorage.getItem(key)
  } catch (e) {
    return null
  }
}
function write(key, value) {
  try {
    if (value == null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
    return true
  } catch (e) {
    return false
  }
}

// Load the optional wrapper in a worker so an absent file is quiet and the
// existing window.LOGIC_MODEL_LIBRARY wrapper can be used unchanged.
const FOLDER_LOADER = `
self.onmessage = ({data: files}) => {
  self.window = self
  for (const file of files) {
    try {
      importScripts(file.url)
      const lib = self.LOGIC_MODEL_LIBRARY
      self.postMessage(lib
        ? { lib, name: file.name }
        : { name: file.name, error: 'it does not set a library' })
      return
    } catch (error) {
      if (error.name === 'NetworkError') continue
      self.postMessage({ name: file.name, error: 'it is not a readable library file' })
      return
    }
  }
  self.postMessage({ missing: true })
}
`

function loadFolderFile() {
  return new Promise((resolve) => {
    let worker, objectUrl
    const finish = (result) => {
      clearTimeout(timeout)
      worker?.terminate()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
      resolve(result)
    }
    const timeout = setTimeout(() => finish({ missing: true }), 3000)
    try {
      objectUrl = URL.createObjectURL(new Blob([FOLDER_LOADER], { type: 'text/javascript' }))
      worker = new Worker(objectUrl)
      worker.onmessage = ({ data }) => finish(data)
      worker.onerror = (event) => {
        event.preventDefault()
        finish({ missing: true })
      }
      const names = [FOLDER_FILE, 'Library file (optional)/' + FOLDER_FILE]
      worker.postMessage(names.map((name) => ({ name, url: new URL(name, document.baseURI).href })))
    } catch {
      finish({ missing: true })
    }
  })
}
// Accept the library as JSON, or as the .js wrapper around the same JSON.
export function parseLibraryText(text) {
  const t = text.trim()
  const start = t.indexOf('{')
  const end = t.lastIndexOf('}')
  if (start < 0 || end < start) throw new Error('it does not contain a library')
  try {
    return JSON.parse(t.slice(start, end + 1))
  } catch (e) {
    throw new Error('it is not a readable library file (' + e.message + ')')
  }
}

export async function initLibrary() {
  const warnings = []
  const chosenRaw = read(CHOSEN_KEY)
  let chosen = null
  if (chosenRaw) {
    try {
      chosen = JSON.parse(chosenRaw)
      const why = validateLibrary(chosen.data)
      if (why) throw new Error(why)
      // A remembered file must not outrank a newer built-in library, or a revised
      // copy of the tool would keep showing last year's wording. It stays in use
      // when it carries a library date at least as new as the built-in one, or
      // when it was chosen while this edition of the tool was in use.
      const current = (chosen.data.libraryDate || '') >= BUILT_IN_DATE || (chosen.builtInDate || '') >= BUILT_IN_DATE
      if (BUILT_IN_DATE && !current) {
        warnings.push(
          `The library file you chose earlier (${chosen.name}) is older than the library built into this version of the tool. To use that file anyway, choose it again.`
        )
        write(CHOSEN_KEY, null)
        chosen = null
      }
    } catch (e) {
      warnings.push(`The library file you chose earlier could not be used: ${e.message}.`)
      write(CHOSEN_KEY, null)
      chosen = null
    }
  }

  const folder = await loadFolderFile()
  if (folder.lib) {
    const why = validateLibrary(folder.lib)
    if (why) warnings.push(`The library file (${folder.name}) could not be used: ${why}.`)
    else {
      folderLib = folder.lib
      folderName = folder.name
    }
  } else if (folder.error) {
    warnings.push(`The library file (${folder.name}) could not be used: ${folder.error}.`)
  }
  LIBRARY.folderAvailable = !!folderLib

  if (chosen) useLibrary(chosen.data, 'chosen', chosen.name)
  else if (folderLib && read(BUILTIN_KEY) !== '1') useLibrary(folderLib, 'folder', folderName)
  else useLibrary(builtInLibrary(), 'built-in', '')

  if (warnings.length) warnings.push(`Using the ${describeSource()} instead.`)
  LIBRARY.warning = warnings.join(' ')
}

export function describeSource() {
  if (LIBRARY.source === 'chosen') return `library file you chose (${LIBRARY.name})`
  if (LIBRARY.source === 'folder') return `library file (${LIBRARY.name})`
  return 'built-in library'
}

// A file the person picked. Throws a plain-words error, leaving the library as it was.
export async function chooseLibraryFile(file) {
  const lib = parseLibraryText(await file.text())
  const why = validateLibrary(lib)
  if (why) throw new Error(`"${file.name}" could not be used: ${why}. The library has not changed.`)
  useLibrary(lib, 'chosen', file.name)
  write(BUILTIN_KEY, null)
  LIBRARY.warning = write(CHOSEN_KEY, JSON.stringify({ name: file.name, data: lib, builtInDate: BUILT_IN_DATE }))
    ? ''
    : `"${file.name}" is in use now, but it is too large for this browser to remember. Choose it again next time you open the tool.`
}

export function useBuiltInLibrary() {
  write(CHOSEN_KEY, null)
  write(BUILTIN_KEY, '1')
  useLibrary(builtInLibrary(), 'built-in', '')
  LIBRARY.warning = ''
}

export function useFolderLibrary() {
  if (!folderLib) return
  write(CHOSEN_KEY, null)
  write(BUILTIN_KEY, null)
  useLibrary(folderLib, 'folder', folderName)
  LIBRARY.warning = ''
}
