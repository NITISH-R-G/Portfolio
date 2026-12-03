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

/** @param {string} text @returns {{label: string, url: string}[]} */
export function parseEvidenceLinks(text) {
  const rows = text.split('\n').map((line) => {
    const at = line.lastIndexOf('|')
    return { label: line.slice(0, Math.max(at, 0)).trim(), url: line.slice(at + 1).trim() }
  })
  return links(rows) ?? []
}
