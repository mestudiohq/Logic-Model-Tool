// The user's personal statement bank: statements saved for reuse across
// projects. localStorage only, same offline promise as the rest of the app.
// Entries carry the stable dataset level tags (L1-L5) like data/statements.json,
// so they group under any preset's levels via dataLevelIds.

const BANK_KEY = 'lmb.userbank.v1'

export function getUserBank() {
  try {
    const raw = localStorage.getItem(BANK_KEY)
    const list = raw ? JSON.parse(raw) : []
    return Array.isArray(list)
      ? list.filter((e) => e && typeof e.text === 'string' && typeof e.levelId === 'string')
      : []
  } catch (e) {
    return []
  }
}

function write(list) {
  try {
    localStorage.setItem(BANK_KEY, JSON.stringify(list))
  } catch (e) {
    throw new Error('Your wording could not be saved for reuse. The current model is unchanged.')
  }
}

// Returns the saved entry, or null when it was a duplicate/empty.
export function saveToUserBank({ levelId, text, sector }) {
  const t = (text || '').trim()
  if (!t || !levelId) return null
  const list = getUserBank()
  const dup = list.find((e) => e.levelId === levelId && e.text.toLowerCase() === t.toLowerCase())
  if (dup) return null
  const entry = {
    id: 'ub-' + Math.random().toString(36).slice(2, 9),
    levelId,
    text: t,
    sector: sector || '',
  }
  list.unshift(entry)
  write(list)
  return entry
}

export function removeFromUserBank(id) {
  write(getUserBank().filter((e) => e.id !== id))
}

// Start over can clear everything the person kept with "Add + save".
export function clearUserBank() {
  try {
    localStorage.removeItem(BANK_KEY)
  } catch (e) {
    throw new Error('Saved wording could not be cleared. Your current model is unchanged.')
  }
}
