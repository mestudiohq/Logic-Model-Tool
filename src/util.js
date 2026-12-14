export function escapeHtml(s) {
  return String(s == null ? '' : s).replace(
    /[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])
  )
}

// For values placed inside a double-quoted HTML attribute. Model data can come
// from an imported project file, so ids and similar values are never trusted.
export const attr = escapeHtml

// Sector/sub-sector slugs are data keys; never show raw kebab-case to users.
export function prettySlug(s) {
  return String(s || '')
    .replace(/-/g, ' ')
    .replace(/^./, (c) => c.toUpperCase())
}
