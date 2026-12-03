/**
 * Evidence links as the admin edits them: one `Label | URL` per line.
 *
 * Parsing goes through the schema's own sanitiser, so the editor accepts exactly what the build
 * would keep and nothing it would drop (`javascript:` URLs among them).
 *
 * @module admin/evidence-links
 */

import { links } from '../core/schema/profile.js'

/** @param {{label?: string, url: string}[]} [list] */
export const formatEvidenceLinks = (list = []) => list.map((l) => `${l.label ?? ''} | ${l.url}`).join('\n')

/**
 * The separator is the first `|` followed by a URL that runs to the end of the line, so both a
 * label and a URL may hold a `|`. Without such a URL it is the last one.
 */
const BEFORE_URL = /\|(?=\s*[a-z][a-z0-9+.-]*:\S*\s*$)/i

const row = (line) => {
  const found = line.search(BEFORE_URL)
  const at = found === -1 ? line.lastIndexOf('|') : found
  return { label: line.slice(0, Math.max(at, 0)).trim(), url: line.slice(at + 1).trim() }
}

/** @param {string} text @returns {{label: string, url: string}[]} */
export function parseEvidenceLinks(text) {
  return links(text.split('\n').map(row)) ?? []
}

/** @param {string} text @returns {string[]} The lines that hold something but would not be saved. */
export function rejectedEvidenceRows(text) {
  return text.split('\n').filter((line) => line.trim() && parseEvidenceLinks(line).length === 0)
}
