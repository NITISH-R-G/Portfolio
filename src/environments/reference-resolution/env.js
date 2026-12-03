/**
 * The environment: `reset`, `step`, and nothing else an agent can reach.
 *
 * ## Observation
 * The instruction, the document source (id, shape, fill and an opaque geometry token), the
 * remaining comparison and step budgets, and the result of the last action.
 *
 * ## Actions
 * - `{type: 'compare', a, b, by: 'x'|'y'|'area'}` answers with the id that is greater. `x` grows
 *   rightward and `y` grows downward, as in SVG. Costs one comparison.
 * - `{type: 'set_fill', id, fill}` edits one element.
 * - `{type: 'submit'}` ends the episode and runs the verifier.
 *
 * Every action costs a step, including a rejected one. A rejected action changes nothing else.
 *
 * ## Reward
 * `+1` once, only when the verifier passes. `-0.02` for each rejected action. There is no
 * positive shaping, so there is nothing to farm. Reward is a training signal; success is the
 * verifier's answer, and the two are reported separately.
 *
 * ## Trust
 * The task, with its hidden geometry, lives in this closure. Whoever holds this object is the
 * trusted host: it can choose seeds, read `reveal()` after the end and supply the secret. An
 * untrusted agent must be given observations and nothing else, and its actions passed to
 * `step` as plain data. The harness in `../harness/` does that. Running an agent's code in
 * the same JavaScript realm as this object is not isolation.
 *
 * @module environments/reference-resolution/env
 */

import { generateTask, SPARE_STEPS } from './scene.js'
import { verify } from './verifier.js'

export const INVALID_ACTION_REWARD = -0.02
export const SUCCESS_REWARD = 1

const KEYS = Object.freeze(['x', 'y', 'area'])
const HEX = /^#[0-9a-f]{6}$/

/**
 * @param {{secret?: string}} [options] Host-only. Without it tasks are public and reproducible
 *   by anyone.
 */
export function createEnv({ secret = '' } = {}) {
  let task = null
  let document = []
  let queries = 0
  let steps = 0
  let done = false
  let verdict = null

  const observe = (last, reward) => ({
    observation: {
      instruction: task.instruction,
      document: document.map((e) => ({
        id: e.id,
        shape: e.shape,
        fill: e.fill,
        geometry: '{{hidden}}',
      })),
      comparisonsLeft: task.queryBudget - queries,
      stepsLeft: task.maxSteps - steps,
      last,
    },
    reward,
    done,
    /** Present only once the episode is over. */
    verification: verdict && {
      success: verdict.success,
      failures: [...verdict.failures],
    },
  })

  const finish = (submitted) => {
    done = true
    verdict = verify(task, document, { submitted })
    return verdict
  }

  function apply(action) {
    const find = (id) => document.find((e) => e.id === id)
    if (action === null || typeof action !== 'object') return { ok: false, error: 'malformed-action' }

    // Each field is read exactly once, so an object whose getters answer differently the second
    // time cannot pass validation with one value and act with another.
    let fields
    try {
      const { type, a, b, by, id, fill } = action
      fields = { type, a, b, by, id, fill }
    } catch {
      return { ok: false, error: 'malformed-action' }
    }
    const { type, a, b, by, id, fill } = fields

    switch (type) {
      case 'compare': {
        if (!KEYS.includes(by)) return { ok: false, error: 'unknown-comparison-key' }
        if (!find(a) || !find(b)) return { ok: false, error: 'unknown-element' }
        if (a === b) return { ok: false, error: 'same-element' }
        if (queries >= task.queryBudget) return { ok: false, error: 'comparison-budget-exhausted' }
        queries += 1
        const value = (id) => task.elements.find((e) => e.id === id)[by]
        return {
          ok: true,
          type: 'compare',
          a,
          b,
          by,
          greater: value(a) > value(b) ? a : b,
        }
      }
      case 'set_fill': {
        const element = find(id)
        if (!element) return { ok: false, error: 'unknown-element' }
        if (typeof fill !== 'string' || !HEX.test(fill)) return { ok: false, error: 'invalid-fill' }
        element.fill = fill
        return { ok: true, type: 'set_fill', id: element.id, fill }
      }
      case 'submit':
        return { ok: true, type: 'submit' }
      default:
        return { ok: false, error: 'unknown-action' }
    }
  }

  return {
    /**
     * @param {{seed: number, level?: 1|2|3, queryBudget?: number}} options `queryBudget`
     *   replaces the level's comparison budget, to measure a policy under a tighter one.
     */
    reset({ seed, level = 1, queryBudget }) {
      const generated = generateTask(seed, level, secret)
      if (queryBudget !== undefined && !(Number.isInteger(queryBudget) && queryBudget >= 0 && queryBudget <= 1000)) {
        throw new RangeError(`queryBudget must be an integer from 0 to 1000, got ${queryBudget}`)
      }
      task = queryBudget === undefined ? generated : { ...generated, queryBudget, maxSteps: queryBudget + SPARE_STEPS }
      document = task.elements.map((e) => ({
        id: e.id,
        shape: e.shape,
        fill: e.fill,
      }))
      queries = 0
      steps = 0
      done = false
      verdict = null
      return observe(null, 0)
    },

    step(action) {
      if (!task) throw new Error('call reset() before step()')
      if (done) return observe({ ok: false, error: 'episode-over' }, 0)

      steps += 1
      const result = apply(action)
      let reward = result.ok ? 0 : INVALID_ACTION_REWARD
      if (result.ok && result.type === 'submit') {
        if (finish(true).success) reward = SUCCESS_REWARD
      } else if (steps >= task.maxSteps) {
        finish(false)
      }
      return observe(result, reward)
    },

    /** Hidden geometry and the right answer, for showing a reader after the episode. */
    reveal() {
      if (!done) throw new Error('reveal() is only available after the episode has ended')
      return {
        elements: task.elements.map((e) => ({ ...e })),
        targetId: verdict.targetId,
      }
    },

    /** Comparisons and steps used so far, for the evaluation harness. */
    usage: () => ({ comparisons: queries, steps }),
  }
}
