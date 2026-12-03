/**
 * Baseline policies and a reference solution.
 *
 * Each one sees only what any agent sees: observations in, actions out. None imports the ground
 * truth or the verifier, so a policy that solves a task has shown the task is solvable from the
 * observation alone.
 *
 * - `guess`      edits a random element. The floor.
 * - `attributes` reads the instruction and edits a random element that matches what is visible in
 *                the source (shape, or colour). The obvious shortcut for a policy that never compares.
 * - `reference`  parses the instruction and spends comparisons to follow the chain.
 *
 * @module environments/reference-resolution/policies
 */

import { COLOURS, EXTREMES, ORDINALS, RELATIONS } from './constants.js'
import { createRng } from './scene.js'

const alternation = (words) => [...words].sort((a, b) => b.length - a.length).join('|')
const ANCHOR = new RegExp(`the (${alternation(ORDINALS)}) (${alternation(Object.keys(COLOURS))}) element`)
const STEP = new RegExp(
  `the (${alternation(Object.keys(EXTREMES))}) (rect|circle) (${alternation(Object.keys(RELATIONS))}) (?=the )`,
  'g',
)

/** The inverse of `describe` in `scene.js`, for the instruction grammar this environment uses. */
export function parseInstruction(instruction) {
  const anchor = ANCHOR.exec(instruction)
  const fill = /\((#[0-9a-f]{6})\)/.exec(instruction)
  if (!anchor || !fill) throw new Error(`unrecognised instruction: ${instruction}`)
  const steps = [...instruction.matchAll(STEP)]
    .map((m) => ({ extreme: m[1], shape: m[2], relation: m[3] }))
    .reverse()
  return { anchor: { rank: ORDINALS.indexOf(anchor[1]) + 1, colour: anchor[2] }, steps, fill: fill[1] }
}

const editAndSubmit = (env, id, fill) => {
  env.step({ type: 'set_fill', id, fill })
  return env.step({ type: 'submit' })
}

export const policies = Object.freeze({
  guess(env, start, seed) {
    const rng = createRng(seed ^ 0x5eed)
    const { fill } = parseInstruction(start.observation.instruction)
    return editAndSubmit(env, rng.pick(start.observation.document).id, fill)
  },

  attributes(env, start, seed) {
    const rng = createRng(seed ^ 0xa77)
    const { anchor, steps, fill } = parseInstruction(start.observation.instruction)
    const last = steps.at(-1)
    const matches = start.observation.document.filter((e) =>
      last ? e.shape === last.shape : e.fill === COLOURS[anchor.colour],
    )
    return editAndSubmit(env, rng.pick(matches).id, fill)
  },

  reference(env, start) {
    const { anchor, steps, fill } = parseInstruction(start.observation.instruction)
    const { document } = start.observation
    const greaterThan = (a, b, by) => {
      const { observation } = env.step({ type: 'compare', a, b, by })
      if (!observation.last.ok) throw new Error(observation.last.error)
      return observation.last.greater === a
    }
    /** Does `a` come before `b` when looking for the greatest (or least) value of `by`? */
    const beats = (a, b, { by, greater }) => greaterThan(a, b, by) === greater

    // The k-th largest of one colour: keep only the best k seen, inserting by comparison.
    let top = []
    for (const e of document.filter((d) => d.fill === COLOURS[anchor.colour])) {
      let at = 0
      let high = top.length
      while (at < high) {
        const middle = (at + high) >> 1
        if (greaterThan(e.id, top[middle], 'area')) high = middle
        else at = middle + 1
      }
      if (at < anchor.rank) top = [...top.slice(0, at), e.id, ...top.slice(at)].slice(0, anchor.rank)
    }
    let current = top[anchor.rank - 1]

    // Each further hop: filter by side of the current element, then take the extreme.
    for (const step of steps) {
      const relation = RELATIONS[step.relation]
      let best = null
      for (const e of document) {
        if (e.id === current || e.shape !== step.shape) continue
        if (!beats(e.id, current, relation)) continue
        if (best === null || beats(e.id, best, EXTREMES[step.extreme])) best = e.id
      }
      current = best
    }
    return editAndSubmit(env, current, fill)
  },
})
