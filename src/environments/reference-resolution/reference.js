/**
 * Ground truth: which element a specification refers to, computed from the full geometry.
 *
 * Used by the generator (to reject ambiguous tasks) and by the verifier. No policy imports it,
 * and a test enforces that.
 *
 * @module environments/reference-resolution/reference
 */

import { COLOURS, EXTREMES, RELATIONS } from './constants.js'

const order = (items, by, greater) => [...items].sort((a, b) => (greater ? b[by] - a[by] : a[by] - b[by]))

/**
 * @returns {{id: string, candidateCounts: number[]} | null} `null` when a stage has no candidate.
 */
export function resolveTarget(elements, spec) {
  const first = elements.filter((e) => e.fill === COLOURS[spec.anchor.colour])
  const counts = [first.length]
  let current = order(first, 'area', true)[spec.anchor.rank - 1]
  if (!current) return null

  for (const step of spec.steps) {
    const relation = RELATIONS[step.relation]
    const anchor = current
    const candidates = elements.filter(
      (e) =>
        e.id !== anchor.id &&
        e.shape === step.shape &&
        (relation.greater ? e[relation.by] > anchor[relation.by] : e[relation.by] < anchor[relation.by])
    )
    counts.push(candidates.length)
    const extreme = EXTREMES[step.extreme]
    current = order(candidates, extreme.by, extreme.greater)[step.nth - 1]
    if (!current) return null
  }
  return { id: current.id, candidateCounts: counts }
}
