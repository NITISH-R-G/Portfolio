/**
 * Baseline policies and a reference solution.
 *
 * Each one sees only what any agent sees: observations in, actions out. None imports the
 * generator, the ground truth or the verifier, and none is told the seed, so a policy that solves
 * a task has shown the task is solvable from the observation alone. Randomised policies seed
 * themselves from the observation.
 *
 * - `guess`      edits a random element. The floor.
 * - `attributes` reads the instruction and edits a random element that matches what is visible in
 *                the source (shape, or colour). The obvious shortcut for a policy that never compares.
 * - `reference`  parses the instruction and spends comparisons to follow the chain.
 *
 * @module environments/reference-resolution/policies
 */

import { COLOURS, EXTREMES, ORDINALS, RELATIONS } from './constants.js'
import { createRng } from './rng.js'

const alternation = (words) => [...words].sort((a, b) => b.length - a.length).join('|')
const ANCHOR = new RegExp(`the (${alternation(ORDINALS)}) (${alternation(Object.keys(COLOURS))}) element`)
const STEP = new RegExp(
  `the (second )?(${alternation(Object.keys(EXTREMES))}) (rect|circle) (${alternation(Object.keys(RELATIONS))}) (?=the )`,
  'g'
)

/** The inverse of `describe` in `scene.js`, for the instruction grammar this environment uses. */
export function parseInstruction(instruction) {
  const anchor = ANCHOR.exec(instruction)
  const fill = /\((#[0-9a-f]{6})\)/.exec(instruction)
  if (!anchor || !fill) throw new Error(`unrecognised instruction: ${instruction}`)
  const steps = [...instruction.matchAll(STEP)]
    .map((m) => ({
      nth: m[1] ? 2 : 1,
      extreme: m[2],
      shape: m[3],
      relation: m[4],
    }))
    .reverse()
  return {
    anchor: { rank: ORDINALS.indexOf(anchor[1]) + 1, colour: anchor[2] },
    steps,
    fill: fill[1],
  }
}

/** Raised inside `reference` when a tightened budget runs out before the chain is resolved. */
class OutOfComparisons extends Error {}

const editAndSubmit = (env, id, fill) => {
  env.step({ type: 'set_fill', id, fill })
  return env.step({ type: 'submit' })
}

export const policies = Object.freeze({
  guess(env, start) {
    const rng = createRng(`guess ${JSON.stringify(start.observation)}`)
    const { fill } = parseInstruction(start.observation.instruction)
    return editAndSubmit(env, rng.pick(start.observation.document).id, fill)
  },

  attributes(env, start) {
    const rng = createRng(`attributes ${JSON.stringify(start.observation)}`)
    const { anchor, steps, fill } = parseInstruction(start.observation.instruction)
    const last = steps.at(-1)
    const matches = start.observation.document.filter((e) =>
      last ? e.shape === last.shape : e.fill === COLOURS[anchor.colour]
    )
    return editAndSubmit(env, rng.pick(matches).id, fill)
  },

  reference(env, start) {
    const { anchor, steps, fill } = parseInstruction(start.observation.instruction)
    const { document } = start.observation
    const greaterThan = (a, b, by) => {
      const { observation } = env.step({ type: 'compare', a, b, by })
      if (observation.last.error === 'comparison-budget-exhausted') throw new OutOfComparisons()
      if (!observation.last.ok) throw new Error(observation.last.error)
      return observation.last.greater === a
    }
    /** Does `a` come before `b` when looking for the greatest (or least) value of `by`? */
    const beats = (a, b, { by, greater }) => greaterThan(a, b, by) === greater

    /** The first `k` of `items` in the order `ahead` describes, by binary insertion. */
    const best = (items, k, ahead) => {
      let top = []
      for (const item of items) {
        let low = 0
        let high = top.length
        while (low < high) {
          const middle = (low + high) >> 1
          if (ahead(item, top[middle])) high = middle
          else low = middle + 1
        }
        if (low < k) top = [...top.slice(0, low), item, ...top.slice(low)].slice(0, k)
      }
      return top
    }

    let current
    try {
      // The anchor: the k-th largest of one colour.
      const ofColour = document.filter((d) => d.fill === COLOURS[anchor.colour]).map((d) => d.id)
      current = best(ofColour, anchor.rank, (a, b) => greaterThan(a, b, 'area'))[anchor.rank - 1]

      // Each further hop: filter by side of the current element, then take the nth extreme.
      for (const step of steps) {
        const relation = RELATIONS[step.relation]
        const candidates = document
          .filter((e) => e.id !== current && e.shape === step.shape)
          .map((e) => e.id)
          .filter((id) => beats(id, current, relation))
        current = best(candidates, step.nth, (a, b) => beats(a, b, EXTREMES[step.extreme]))[step.nth - 1]
      }
    } catch (error) {
      if (!(error instanceof OutOfComparisons)) throw error
      // Gives up without editing: a guess here would blur what the budget measures.
      return env.step({ type: 'submit' })
    }
    return editAndSubmit(env, current, fill)
  },
})
