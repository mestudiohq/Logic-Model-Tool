import { zipSync, strToU8 } from 'fflate'

// Shared helpers for the hand-authored OOXML exports (.docx / .xlsx). Both
// formats are zip archives of XML parts; fflate is the only dependency.

// Characters that XML 1.0 forbids even when escaped. Text pasted from other
// applications can carry them, and a single one makes Word or Excel report the
// generated file as corrupt, so they are dropped before escaping. Tab (9),
// newline (10), and carriage return (13) are legal and kept.
function stripXmlIllegal(s) {
  let out = ''
  for (const ch of s) {
    const c = ch.codePointAt(0)
    const legal =
      c === 9 ||
      c === 10 ||
      c === 13 ||
      (c >= 0x20 && c <= 0xd7ff) ||
      (c >= 0xe000 && c <= 0xfffd) ||
      (c >= 0x10000 && c <= 0x10ffff)
    if (legal) out += ch
  }
  return out
}

export function escapeXml(s) {
  return stripXmlIllegal(String(s == null ? '' : s)).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]
  )
}

export function zipParts(parts) {
  const files = {}
  // XML strings are encoded; binary parts (e.g. an embedded PNG) pass through.
  for (const [path, part] of Object.entries(parts))
    files[path] = part instanceof Uint8Array ? part : strToU8(part)
  return zipSync(files)
}

export function downloadBytes(bytes, filename, mime) {
  const blob = new Blob([bytes], { type: mime })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

export const COLLECTS_LABEL = { yes: 'Yes', not_yet: 'No', not_sure: 'Not sure' }

export function collectsLabel(v, flagged) {
  const base = COLLECTS_LABEL[v] || ''
  return flagged && base ? base + ' (requires new data collection)' : base
}
