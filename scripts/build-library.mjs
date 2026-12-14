// Writes the shipped library as standalone files next to the build, so it can be
// edited and used without rebuilding: dist/library/logic-model-library.json (to
// edit, or to choose in the tool) and dist/library/logic-model-library.js (the same
// library wrapped as a script; place it next to the HTML and the tool finds it).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
const read = (p) => JSON.parse(readFileSync(new URL('../' + p, import.meta.url), 'utf8'))
const library = {
  format: 'logic-model-library',
  version: 1,
  libraryDate: read('data/library-info.json').libraryDate,
  statements: read('data/statements.json').statements,
  indicators: read('data/indicators.json').indicators,
  models: read('data/models.json').models,
  spine: read('data/spine.json'),
}
const out = new URL('../dist/library/', import.meta.url)
mkdirSync(out, { recursive: true })
const json = JSON.stringify(library, null, 2)
writeFileSync(new URL('logic-model-library.json', out), json + '\n')
writeFileSync(
  new URL('logic-model-library.js', out),
  '// Statement and indicator library for the Logic Model Builder. Keep this file in the\n' +
    '// same folder as the builder\'s HTML page and the builder uses it in place of its\n' +
    '// built-in library. Everything after the = sign is plain JSON.\n' +
    'window.LOGIC_MODEL_LIBRARY = ' + json + ';\n'
)
console.log(`library: ${library.statements.length} statements, ${library.indicators.length} indicators, ${library.models.length} example programs`)
