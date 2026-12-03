/**
 * Task generation.
 *
 * A scene is a handful of shapes whose geometry the agent never sees. The instruction refers to
 * one of them by what it looks like when rendered ("the second largest red element"), and the
 * source the agent reads says nothing about size or position.
 *
 * A task is a pure function of `(seed, level, secret)`. With no secret the task is public and
 * anyone can regenerate it, which is what development seeds and the browser demo want. A host
 * evaluating an agent it does not trust supplies a secret, and the seed then identifies a task
 * only to someone who also holds it. Element ids come from their own stream.
 *
 * Ties are impossible by construction: areas, x positions and y positions are each drawn
 * without replacement.
 *
 * @module environments/reference-resolution/scene
 */

import { COLOURS, EXTREMES, ORDINALS, RELATIONS, SHAPES, TARGET_COLOURS } from './constants.js'
import { resolveTarget } from './reference.js'
import { createRng } from './rng.js'

/**
 * `queryBudget` is the reference solver's worst case for `n` elements, so every task is
 * solvable: `2n` to find the k-th largest anchor (k is at most 3), plus `3n` for each further
 * hop (one side test per element, then at most two comparisons to keep the best two). It stays
 * below the roughly `3 * n * log2(n)` comparisons needed to order the whole scene on all keys.
 */
export const LEVELS = Object.freeze({
  1: Object.freeze({ elements: 8, hops: 1, queryBudget: 16 }),
  2: Object.freeze({ elements: 12, hops: 2, queryBudget: 60 }),
  3: Object.freeze({ elements: 16, hops: 3, queryBudget: 128 }),
})

/** Comparisons the browser demo, the baselines and the harness add on top for other actions. */
export const SPARE_STEPS = 8

const MAX_ATTEMPTS = 5000

const distinct = (rng, count, low, step, slots) =>
  rng.shuffle(Array.from({ length: slots }, (_, i) => low + i * step)).slice(0, count)

function drawElements(rng, idRng, count) {
  const areas = distinct(rng, count, 400, 120, 60)
  const xs = distinct(rng, count, 40, 20, 46)
  const ys = distinct(rng, count, 40, 20, 31)
  const ids = new Set()
  while (ids.size < count) ids.add(`e${(idRng.int(0xffffff) + 0x1000000).toString(16).slice(1)}`)
  const fills = Object.values(COLOURS)
  return [...ids].map((id, i) => ({
    id,
    shape: rng.pick(SHAPES),
    fill: rng.pick(fills),
    area: areas[i],
    x: xs[i],
    y: ys[i],
  }))
}

function drawSpec(rng, hops) {
  const colours = Object.keys(COLOURS)
  const anchor = {
    rank: rng.int(ORDINALS.length) + 1,
    colour: rng.pick(colours),
  }
  const steps = []
  for (let i = 1; i < hops; i += 1) {
    steps.push({
      nth: rng.int(2) + 1,
      extreme: rng.pick(Object.keys(EXTREMES)),
      shape: rng.pick(SHAPES),
      relation: rng.pick(Object.keys(RELATIONS)),
    })
  }
  return { anchor, steps }
}

/** The instruction the agent reads. `parseInstruction` in `policies.js` is its inverse. */
export function describe(spec, targetColour) {
  let phrase = `the ${ORDINALS[spec.anchor.rank - 1]} ${spec.anchor.colour} element`
  for (const step of spec.steps) {
    const nth = step.nth === 2 ? 'second ' : ''
    phrase = `the ${nth}${step.extreme} ${step.shape} ${step.relation} ${phrase}`
  }
  return `Change the fill of ${phrase} to ${targetColour}.`
}

const freeze = (value) => {
  if (value && typeof value === 'object') Object.values(value).forEach(freeze)
  return Object.freeze(value)
}

/**
 * @param {number} seed
 * @param {1|2|3} level
 * @param {string} [secret]  Held by the host. Never part of an observation or a log.
 */
export function generateTask(seed, level, secret = '') {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
    throw new RangeError(`seed must be an integer from 0 to 4294967295, got ${seed}`)
  }
  const config = Object.hasOwn(LEVELS, level) ? LEVELS[level] : undefined
  if (!config) throw new RangeError(`unknown level ${level}`)
  if (typeof secret !== 'string') throw new TypeError('secret must be a string')

  const key = JSON.stringify([secret, seed, Number(level)])
  const rng = createRng(`scene ${key}`)
  const idRng = createRng(`ids ${key}`)
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const elements = drawElements(rng, idRng, config.elements)
    const spec = drawSpec(rng, config.hops)
    // Rejected unless every stage of the chain has a real choice to make: a stage with no more
    // candidates than the rank asked for could be answered with less looking.
    const resolution = resolveTarget(elements, spec)
    const ranks = [spec.anchor.rank, ...spec.steps.map((step) => step.nth)]
    if (!resolution || resolution.candidateCounts.some((n, i) => n < ranks[i] + 1)) continue

    const colourName = rng.pick(Object.keys(TARGET_COLOURS))
    return freeze({
      level: Number(level),
      elements: rng.shuffle(elements),
      spec,
      targetFill: TARGET_COLOURS[colourName],
      instruction: describe(spec, `${colourName} (${TARGET_COLOURS[colourName]})`),
      queryBudget: config.queryBudget,
      maxSteps: config.queryBudget + SPARE_STEPS,
    })
  }
  throw new Error(`no unambiguous task for seed ${seed} at level ${level}`)
}
